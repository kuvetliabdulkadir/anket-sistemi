// İçe aktarma uçlarının uçtan uca testleri: gerçek Nest uygulaması, gerçek PostgreSQL,
// gerçek HTTP istekleri. Sözleşme: frontend/packages/api/src/imports.ts
//
// Çalıştırma: npm run test:e2e   (DATABASE_URL ve APP_ENCRYPTION_KEY .env'den gelir)
//
// Kendi kiracısını ('e2e-imports') kurar. Her testten önce kişiler, geçmişleri, birim
// atamaları, grup üyelikleri ve aktarım partileri silinip sabit kurgu yeniden kurulur.
// Kullanıcılar ve denetim kayıtları SİLİNMEZ: audit.log değiştirilemez bir tablodur.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../../../src/app.module.js';
import { ApiExceptionFilter } from '../../../src/common/http/api-exception.filter.js';
import { govdeSinirlariniKur } from '../../../src/common/http/body-limits.js';
import { LoginRateLimitGuard } from '../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../src/modules/auth/lib/password.js';
import { PeopleCryptoService } from '../../../src/modules/people/services/people-crypto.service.js';
import { cerez, kullaniciYaz, rolYaz } from '../../helpers/e2e.js';

/** Süper yönetici: kapsam sınırı yok, her izni var. */
const ADMIN = 'e2e-imports-admin@ozbag.local';
/** people.manage + people.import: kapsamı kök birimin alt ağacı. */
const AKTARAN = 'e2e-imports-manager@ozbag.local';
/** Yalnız people.manage: içe aktarma ucuna giremez. */
const OKUR = 'e2e-imports-reader@ozbag.local';
const PAROLA = 'E2eParola123';

const KOK_PATH = 'e2e_imports_kok';
const DIS_PATH = 'e2e_imports_dis';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let sifre: PeopleCryptoService;

let tenantId: string;
let kokId: string;
let uretimId: string;
let satisId: string;
let disBirimId: string;
let statikGrupId: string;

/** Sabit kurgu. */
let kilitliId: string; // entegrasyondan gelen kayıt: Excel ile değiştirilemez
let mevcutId: string; // sicili S-100 olan aktif kişi
const MEVCUT_TEL = '+905551230001';
const KILITLI_TEL = '+905551230002';

async function giris(email: string): Promise<string> {
  const res = await sunucu.post('/api/auth/login').send({ email, password: PAROLA }).expect(200);
  return cerez(res);
}

/** Sözleşmedeki ImportRow; testler yalnız değişen alanı verir. */
function satir(ustu: Record<string, unknown> = {}) {
  return {
    rowNo: 2,
    firstName: 'Yeni',
    lastName: 'Kişi',
    phone: '0532 000 00 11',
    externalRef: 'S-900',
    unit: uretimId,
    unitRaw: 'Üretim',
    type: 'employee',
    typeRaw: 'Çalışan',
    email: '',
    group: '',
    warnings: [],
    ...ustu,
  };
}

async function onizleme(
  oturum: string,
  satirlar: Record<string, unknown>[],
  hash = `h-${Math.random()}`,
): Promise<{ id: string; rows: { rowNo: number; status: string; errors: { message: string }[]; warnings: string[]; candidates: { id: string }[] }[]; counts: Record<string, number>; previousUpload: string | null }> {
  const res = await sunucu
    .post('/api/imports/preview')
    .set('Cookie', oturum)
    .send({ fileName: 'personel.xlsx', hash, rows: satirlar })
    .expect(200);
  return res.body;
}

async function uygula(
  oturum: string,
  previewId: string,
  govde: Record<string, unknown> = {},
  key = `key-${Math.random()}`,
) {
  const res = await sunucu
    .post(`/api/imports/${previewId}/commit`)
    .set('Cookie', oturum)
    .set('Idempotency-Key', key)
    .send({ mode: 'upsert', decisions: {}, deactivateMissing: null, ...govde })
    .expect(200);
  return res.body;
}

/** Kişiyi doğrudan veritabanına yazar (API'nin yazamadığı durumlar için). */
async function kisiTohumla(veri: {
  unitId: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  externalRef?: string | null;
  source?: 'manual' | 'excel' | 'integration';
  passive?: boolean;
}): Promise<string> {
  const t = veri.phone
    ? {
        enc: sifre.encryptPhone(veri.phone),
        bidx: sifre.phoneIndex(veri.phone),
        last4: veri.phone.slice(-4),
      }
    : null;

  const r = await pool.query<{ id: string }>(
    `INSERT INTO people.persons
       (tenant_id, first_name, last_name, unit_id, phone_enc, phone_bidx, phone_last4,
        external_ref, source, status, deactivated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     RETURNING id::text AS id`,
    [
      tenantId,
      veri.firstName,
      veri.lastName,
      veri.unitId,
      t?.enc ?? null,
      t?.bidx ?? null,
      t?.last4 ?? null,
      veri.externalRef ?? null,
      veri.source ?? 'manual',
      veri.passive ? 'passive' : 'active',
      veri.passive ? new Date() : null,
    ],
  );
  const id = r.rows[0]!.id;
  await pool.query(
    `INSERT INTO people.unit_assignments (person_id, unit_id, valid_from) VALUES ($1,$2,now())`,
    [id, veri.unitId],
  );
  // Rolsüz kişi her içe aktarmada "rol eklenecek" sayılır; gerçek kayıtların rolü olur.
  await pool.query(
    `INSERT INTO people.person_roles (person_id, role_id)
     SELECT $1, id FROM people.roles WHERE tenant_id = $2 AND code = 'employee'`,
    [id, tenantId],
  );
  return id;
}

async function ham(id: string) {
  const r = await pool.query(
    `SELECT first_name, last_name, people.primary_role(id) AS type, unit_id::text AS unit_id, external_ref, status, source,
            phone_last4, sms_ok, wa_ok, email_ok,
            (phone_enc IS NOT NULL) AS tel_sifreli, (email_enc IS NOT NULL) AS eposta_sifreli
       FROM people.persons WHERE id = $1`,
    [id],
  );
  return r.rows[0]!;
}

async function kisiBul(ref: string) {
  const r = await pool.query<{ id: string }>(
    `SELECT id::text AS id FROM people.persons WHERE tenant_id = $1 AND external_ref = $2`,
    [tenantId, ref],
  );
  return r.rows[0]?.id ?? null;
}

async function parti(id: string) {
  const r = await pool.query(
    `SELECT state, file_name, added_ct, updated_ct, skipped_ct, deactivated_ct, error_ct,
            (content_hash IS NOT NULL) AS hash_var, (file_id IS NULL) AS dosya_yok
       FROM people.import_batches WHERE id = $1`,
    [id],
  );
  return r.rows[0]!;
}

async function partiSatirlari(id: string) {
  const r = await pool.query<{ row_no: number; outcome: string | null; person_id: string | null }>(
    `SELECT row_no, outcome, person_id::text AS person_id FROM people.import_rows
      WHERE batch_id = $1 ORDER BY row_no`,
    [id],
  );
  return r.rows;
}

async function gecmis(personId: string) {
  const r = await pool.query<{ field: string; old_value: string | null; new_value: string | null; reason: string | null }>(
    `SELECT field, old_value, new_value, reason FROM people.person_history
      WHERE person_id = $1 ORDER BY id`,
    [personId],
  );
  return r.rows;
}

async function denetim(action: string) {
  const r = await pool.query<{ action: string; meta: Record<string, unknown> | null }>(
    `SELECT action, meta FROM audit.log WHERE tenant_id = $1 AND action = $2 ORDER BY id DESC LIMIT 3`,
    [tenantId, action],
  );
  return r.rows;
}

beforeAll(async () => {
  const modul = await Test.createTestingModule({ imports: [AppModule] }).compile();

  app = modul.createNestApplication<NestExpressApplication>({ logger: ['error'] });
  app.use(cookieParser());
  govdeSinirlariniKur(app); // main.ts ile aynı gövde sınırları
  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  app.useGlobalFilters(new ApiExceptionFilter());
  await app.init();

  sunucu = request(app.getHttpServer());
  hizSiniri = modul.get(LoginRateLimitGuard, { strict: false });
  sifre = modul.get(PeopleCryptoService, { strict: false });
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await veriKur();
});

afterAll(async () => {
  await pool?.end();
  await app?.close();
});

beforeEach(async () => {
  hizSiniri.sifirla();
  await temizle();

  kilitliId = await kisiTohumla({
    unitId: uretimId,
    firstName: 'Kilitli',
    lastName: 'Kayıt',
    phone: KILITLI_TEL,
    externalRef: 'ENT001',
    source: 'integration',
  });
  mevcutId = await kisiTohumla({
    unitId: uretimId,
    firstName: 'Ahmet',
    lastName: 'Yılmaz',
    phone: MEVCUT_TEL,
    externalRef: 'S-100',
  });
});

async function temizle(): Promise<void> {
  const k = `(SELECT id FROM people.persons WHERE tenant_id = ${Number(tenantId)})`;
  const b = `(SELECT id FROM people.import_batches WHERE tenant_id = ${Number(tenantId)})`;
  await pool.query(`DELETE FROM people.import_rows WHERE batch_id IN ${b}`);
  await pool.query('DELETE FROM people.import_batches WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM people.import_layouts WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM sys.idempotency_keys WHERE tenant_id = $1', [tenantId]);
  await pool.query(`DELETE FROM people.group_members WHERE person_id IN ${k}`);
  await pool.query(`DELETE FROM people.person_history WHERE person_id IN ${k}`);
  await pool.query(`DELETE FROM people.unit_assignments WHERE person_id IN ${k}`);
  await pool.query('DELETE FROM people.persons WHERE tenant_id = $1', [tenantId]);
}

/** Test kiracısı, izinler, birimler, grup, üç kullanıcı ve rol atamaları. */
async function veriKur(): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');

    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E İçe Aktarma','e2e-imports')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      )
    ).rows[0].id;

    const { PERMISSION_CATALOG } = await import('../../../src/common/security/permissions.js');
    for (const izin of PERMISSION_CATALOG) {
      await c.query(
        `INSERT INTO iam.permissions (name, module, is_sensitive) VALUES ($1,$2,$3)
         ON CONFLICT (name) DO UPDATE SET module = EXCLUDED.module, is_sensitive = EXCLUDED.is_sensitive`,
        [izin.code, izin.group, izin.sensitive],
      );
    }

    const turId = (
      await c.query(
        `INSERT INTO org.unit_types (tenant_id, code, name, icon)
         VALUES ($1,'e2e-i-dept','E2E Departman','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;

    const birimKur = async (kod: string, ad: string, yol: string, ustId: string | null) =>
      (
        await c.query(
          `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
           VALUES ($1,$2,$3,$4,$5::ltree,$6,$7)
           ON CONFLICT (tenant_id, code) DO UPDATE
             SET name = EXCLUDED.name, status = 'active', deactivated_at = NULL
           RETURNING id`,
          [tenantId, turId, ad, kod, yol, yol.split('.').length - 1, ustId],
        )
      ).rows[0].id as string;

    kokId = await birimKur('E2EIKOK', 'E2E Kök', KOK_PATH, null);
    uretimId = await birimKur('E2EIURT', 'Üretim', `${KOK_PATH}.uretim`, kokId);
    satisId = await birimKur('E2EISAT', 'Satış', `${KOK_PATH}.satis`, kokId);
    disBirimId = await birimKur('E2EIDIS', 'E2E Dış Kök', DIS_PATH, null);

    statikGrupId = (
      await c.query(
        `INSERT INTO people.groups (tenant_id, name, is_dynamic) VALUES ($1,'E2E Aktarım Grubu',false)
         ON CONFLICT (tenant_id, name) DO UPDATE SET is_dynamic = false RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;

    const kullaniciKur = (email: string, ad: string, superAdmin: boolean) =>
      kullaniciYaz(c, tenantId, ozet, email, ad, superAdmin);

    const adminId = await kullaniciKur(ADMIN, 'E2E Aktarım Admini', true);
    const aktaranId = await kullaniciKur(AKTARAN, 'E2E Aktarımcı', false);
    const okurId = await kullaniciKur(OKUR, 'E2E Aktarım Okuru', false);

    const rolKur = (ad: string, izinler: string[]) => rolYaz(c, tenantId, ad, izinler);

    const aktaranRol = await rolKur('E2E Aktarım Yetkisi', ['people.manage', 'people.import']);
    const okurRol = await rolKur('E2E Aktarım Okuma', ['people.manage']);

    const atama = async (userId: string, rolId: string) => {
      await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [userId]);
      await c.query(
        `INSERT INTO iam.role_assignments
           (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
         VALUES ($1,$2,$3,$4::ltree,true,$5)`,
        [userId, rolId, kokId, KOK_PATH, adminId],
      );
      await c.query('DELETE FROM iam.special_grants WHERE user_id=$1', [userId]);
    };

    await atama(aktaranId, aktaranRol);
    await atama(okurId, okurRol);

    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

describe('izinler', () => {
  it('oturumsuz 401 UNAUTHENTICATED', async () => {
    const res = await sunucu.get('/api/imports').expect(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
  });

  // O10: 10 MB ayrıştırıcı yalnız geçerli oturumla çalışır; oturumsuz büyük gövde 2 MB'ta kesilir
  it('oturumsuz veya uydurma çerezli 3 MB gövde ayrıştırılmadan 413 alır, oturumlu istek okunur', async () => {
    const buyuk = { fileName: 'x'.repeat(3 * 1024 * 1024), hash: 'h', rows: [] };
    await sunucu.post('/api/imports/preview').send(buyuk).expect(413);
    await sunucu
      .post('/api/imports/preview')
      .set('Cookie', 'anket_session=uydurma')
      .send(buyuk)
      .expect(413);
    await sunucu
      .post('/api/imports/preview')
      .set('Cookie', 'anket_session=00000000-0000-0000-0000-000000000000')
      .send(buyuk)
      .expect(413);
    const oturum = await giris(AKTARAN);
    const res = await sunucu.post('/api/imports/preview').set('Cookie', oturum).send(buyuk);
    expect(res.status).toBe(400); // gövde okundu, DTO doğrulaması reddetti
  });

  it('people.import izni olmayan kullanıcı giremez: 403 FORBIDDEN', async () => {
    const oturum = await giris(OKUR);
    const res = await sunucu
      .post('/api/imports/preview')
      .set('Cookie', oturum)
      .send({ fileName: 'a.xlsx', hash: 'h1', rows: [] })
      .expect(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });
});

describe('önizleme', () => {
  it('hiçbir kişi yazmaz, parti ready durumunda kalır', async () => {
    const oturum = await giris(AKTARAN);
    const once = (await pool.query('SELECT count(*) FROM people.persons WHERE tenant_id=$1', [tenantId])).rows[0].count;

    const p = await onizleme(oturum, [satir()]);

    expect(p.rows[0].status).toBe('new');
    expect(p.counts).toMatchObject({ valid: 1, error: 0, warning: 0 });
    const sonra = (await pool.query('SELECT count(*) FROM people.persons WHERE tenant_id=$1', [tenantId])).rows[0].count;
    expect(sonra).toBe(once);

    const b = await parti(p.id);
    expect(b.state).toBe('ready');
    expect(b.file_name).toBe('personel.xlsx');
    // Karar: dosyanın kendisi saklanmıyor, yalnız adı ve parmak izi.
    expect(b.dosya_yok).toBe(true);
    expect(b.hash_var).toBe(true);
    expect(await partiSatirlari(p.id)).toHaveLength(1);
  });

  it('eşleşen kayıtta değişiklikleri uyarı olarak gösterir', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [
      satir({ externalRef: 'S-100', firstName: 'Ahmet', lastName: 'Yılmaz', phone: MEVCUT_TEL, unit: satisId, unitRaw: 'Satış' }),
    ]);

    expect(p.rows[0].status).toBe('update');
    expect(p.rows[0].warnings).toContain('Birim değişecek: Üretim → Satış');
  });

  it('değişmeyen satırı "unchanged" sayar', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [
      satir({ externalRef: 'S-100', firstName: 'Ahmet', lastName: 'Yılmaz', phone: MEVCUT_TEL }),
    ]);
    expect(p.rows[0].status).toBe('unchanged');
    expect(p.counts.unchanged).toBe(1);
  });

  it('entegrasyon kaydını Excel ile güncellemeyi reddeder', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [
      satir({ externalRef: 'ENT001', firstName: 'Başka', lastName: 'Ad', phone: KILITLI_TEL }),
    ]);
    expect(p.rows[0].status).toBe('error');
    expect(p.rows[0].errors[0].message).toBe(
      'Kayıt şirket sisteminden geliyor; buradan güncellenemez',
    );
  });

  it('kapsam dışı birime yazmayı reddeder', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [satir({ unit: disBirimId, unitRaw: 'Dış' })]);
    expect(p.rows[0].status).toBe('error');
    expect(p.rows[0].errors[0].message).toBe('Birim kapsamınız dışında');
  });

  it('aynı dosya ikinci kez yüklenirse önceki yükleme zamanını döner', async () => {
    const oturum = await giris(AKTARAN);
    const hash = 'ayni-dosya-ozeti';
    const ilk = await onizleme(oturum, [satir()], hash);
    expect(ilk.previousUpload).toBeNull();

    const ikinci = await onizleme(oturum, [satir()], hash);
    expect(ikinci.previousUpload).not.toBeNull();
  });
});

describe('uygulama', () => {
  it('yeni kişiyi yazar: telefon şifreli, kaynak excel, geçmişe kayıt satırı', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [satir({ email: 'yeni@ozbag.local', group: 'E2E Aktarım Grubu' })]);
    const sonuc = await uygula(oturum, p.id);

    expect(sonuc).toMatchObject({ added: 1, updated: 0, skipped: 0, deactivated: 0 });

    const id = await kisiBul('S-900');
    expect(id).not.toBeNull();
    const k = await ham(id!);
    expect(k).toMatchObject({
      first_name: 'Yeni',
      last_name: 'Kişi',
      source: 'excel',
      status: 'active',
      phone_last4: '0011',
      tel_sifreli: true,
      eposta_sifreli: true,
      sms_ok: true,
    });

    // Dosyadan gelen kişi de rolsüz kalmaz: türünün rolüyle açılır (çoklu rol planı).
    const rol = await pool.query<{ code: string }>(
      `SELECT r.code FROM people.person_roles pr
         JOIN people.roles r ON r.id = pr.role_id WHERE pr.person_id = $1`,
      [id],
    );
    expect(rol.rows.map((r) => r.code)).toEqual(['employee']);

    // Dosyadaki grup adı statik gruba üyelik olur.
    const uye = await pool.query('SELECT 1 FROM people.group_members WHERE group_id=$1 AND person_id=$2', [statikGrupId, id]);
    expect(uye.rowCount).toBe(1);

    expect((await gecmis(id!)).map((g) => g.field)).toContain('created');
    const b = await parti(p.id);
    expect(b).toMatchObject({ state: 'applied', added_ct: 1 });
    expect((await partiSatirlari(p.id))[0]).toMatchObject({ outcome: 'add', person_id: id });
    expect((await denetim('person.import'))[0]?.meta).toMatchObject({ added: 1, source: 'excel' });
  });

  it('aynı Idempotency-Key ikinci kez gelirse iş tekrarlanmaz', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [satir()]);
    const key = 'tek-seferlik-anahtar';

    const ilk = await uygula(oturum, p.id, {}, key);
    const ikinci = await uygula(oturum, p.id, {}, key);

    expect(ikinci).toEqual(ilk);
    const sayi = await pool.query('SELECT count(*)::int AS n FROM people.persons WHERE tenant_id=$1 AND external_ref=$2', [tenantId, 'S-900']);
    expect(sayi.rows[0].n).toBe(1);
  });

  it('Idempotency-Key başlığı yoksa 400 döner', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [satir()]);
    const res = await sunucu
      .post(`/api/imports/${p.id}/commit`)
      .set('Cookie', oturum)
      .send({ mode: 'upsert', decisions: {}, deactivateMissing: null })
      .expect(400);
    expect(res.body.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
  });

  it('eşleşen kaydı günceller, SMS izni ve e-postayı korur, geçmişe birim satırı yazar', async () => {
    const oturum = await giris(AKTARAN);
    await pool.query('UPDATE people.persons SET sms_ok=false, email_enc=$2 WHERE id=$1', [
      mevcutId,
      sifre.encryptEmail('eski@ozbag.local'),
    ]);

    const p = await onizleme(oturum, [
      satir({ externalRef: 'S-100', firstName: 'Ahmet', lastName: 'Yılmaz', phone: MEVCUT_TEL, unit: satisId, unitRaw: 'Satış' }),
    ]);
    const sonuc = await uygula(oturum, p.id);

    expect(sonuc).toMatchObject({ added: 0, updated: 1 });
    const k = await ham(mevcutId);
    expect(k.unit_id).toBe(satisId);
    // Dosyada olmayan alanlar korunur: izin kutusu ve e-posta silinmez.
    expect(k.sms_ok).toBe(false);
    expect(k.eposta_sifreli).toBe(true);

    const g = await gecmis(mevcutId);
    const birim = g.find((x) => x.field === 'unit');
    expect(birim).toMatchObject({ old_value: 'Üretim', new_value: 'Satış' });
    expect(birim!.reason).toContain('Excel içe aktarma');
  });

  it('izin kolonları: yenide dosyadaki değer, güncellemede yalnız dolu hücre yazılır', async () => {
    const oturum = await giris(AKTARAN);
    await pool.query('UPDATE people.persons SET sms_ok=true, wa_ok=false, email_ok=true WHERE id=$1', [mevcutId]);

    const p = await onizleme(oturum, [
      satir({ smsOk: 'Hayır', waOk: 'Evet', emailOk: 'hayır' }),
      // Mevcut kişi: yalnız WhatsApp dolu; SMS ve e-posta boş = korunur.
      satir({ rowNo: 3, externalRef: 'S-100', firstName: 'Ahmet', lastName: 'Yılmaz', phone: MEVCUT_TEL, smsOk: '', waOk: '1', emailOk: '' }),
    ]);
    expect(p.rows[1]).toMatchObject({ status: 'update', warnings: ['WhatsApp izni açılacak'] });
    await uygula(oturum, p.id);

    const yeni = await ham((await kisiBul('S-900'))!);
    expect(yeni).toMatchObject({ sms_ok: false, wa_ok: true, email_ok: false });
    expect(await ham(mevcutId)).toMatchObject({ sms_ok: true, wa_ok: true, email_ok: true });
  });

  it('tanınmayan izin değeri satırı hatalı yapar', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [satir({ emailOk: 'belki' })]);
    expect(p.rows[0].status).toBe('error');
    expect(p.rows[0].errors[0].message).toContain('İzin değeri tanınmadı');
  });

  it('dosyadaki farklı tür rolü EKLER, mevcut rolü silmez', async () => {
    // Planın 2. riski: eşleşen kişinin rollerini dosyadan gelen tek değerle ezmek.
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [
      satir({
        externalRef: 'S-100',
        firstName: 'Ahmet',
        lastName: 'Yılmaz',
        phone: MEVCUT_TEL,
        type: 'customer',
        typeRaw: 'Müşteri',
      }),
    ]);
    expect(p.rows[0].status).not.toBe('error');

    const sonuc = await uygula(oturum, p.id);
    expect(sonuc).toMatchObject({ updated: 1 });

    const roller = await pool.query<{ code: string }>(
      `SELECT r.code FROM people.person_roles pr JOIN people.roles r ON r.id = pr.role_id
        WHERE pr.person_id = $1 ORDER BY r.sort`,
      [mevcutId],
    );
    expect(roller.rows.map((r) => r.code)).toEqual(['employee', 'customer']);
    // Birincil tür dosyadan değişmez.
    expect((await ham(mevcutId)).type).toBe('employee');
  });

  it('onlyNew modunda mevcut kayıt güncellenmez, sebebiyle atlanır', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [
      satir({ externalRef: 'S-100', firstName: 'Ahmet', lastName: 'Yılmaz', phone: MEVCUT_TEL, unit: satisId, unitRaw: 'Satış' }),
    ]);
    const sonuc = await uygula(oturum, p.id, { mode: 'onlyNew' });

    expect(sonuc).toMatchObject({ updated: 0, skipped: 1 });
    expect(sonuc.skippedRows[0].reason).toContain('Yalnız yeni ekle');
    expect((await ham(mevcutId)).unit_id).toBe(uretimId);
  });

  it('hatalı satır atlanır, temiz satır yazılır', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [
      satir({ rowNo: 2, phone: '0212 123 45 67', externalRef: 'S-901' }),
      satir({ rowNo: 3, externalRef: 'S-902', phone: '0532 000 00 22' }),
    ]);
    const sonuc = await uygula(oturum, p.id);

    expect(sonuc).toMatchObject({ added: 1, skipped: 1 });
    expect(await kisiBul('S-901')).toBeNull();
    expect(await kisiBul('S-902')).not.toBeNull();
  });

  it('olası tekrarda karar verilmezse satır yazılmaz', async () => {
    const oturum = await giris(AKTARAN);
    // Aynı birimde aynı adlı aktif kişi var (Ahmet Yılmaz), sicil ve telefon farklı.
    const p = await onizleme(oturum, [
      satir({ firstName: 'Ahmet', lastName: 'Yılmaz', externalRef: 'S-903', phone: '0532 000 00 33' }),
    ]);
    expect(p.rows[0].status).toBe('duplicate');
    expect(p.rows[0].candidates[0].id).toBe(mevcutId);

    const sonuc = await uygula(oturum, p.id);
    expect(sonuc).toMatchObject({ added: 0, skipped: 1 });
    expect(await kisiBul('S-903')).toBeNull();
  });

  it('olası tekrarda "farklı kişi" denirse yeni kayıt açılır', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [
      satir({ rowNo: 7, firstName: 'Ahmet', lastName: 'Yılmaz', externalRef: 'S-904', phone: '0532 000 00 44' }),
    ]);
    const sonuc = await uygula(oturum, p.id, { decisions: { 7: { action: 'new' } } });

    expect(sonuc.added).toBe(1);
    expect(await kisiBul('S-904')).not.toBeNull();
  });

  it('olası tekrarda "aynı kişi" denirse hedef kayıt güncellenir', async () => {
    const oturum = await giris(AKTARAN);
    // Aynı birimde aynı adlı aktif kişi (mevcutId) var; dosyadaki satırın sicili farklı.
    const p = await onizleme(oturum, [
      satir({ rowNo: 8, firstName: 'Ahmet', lastName: 'Yılmaz', externalRef: 'S-905', phone: '0532 000 00 55' }),
    ]);
    expect(p.rows[0].status).toBe('duplicate');

    const sonuc = await uygula(oturum, p.id, {
      decisions: { 8: { action: 'update', targetId: mevcutId } },
    });

    expect(sonuc).toMatchObject({ added: 0, updated: 1 });
    // Yeni kayıt AÇILMADI, var olan kayda yazıldı
    expect(await kisiBul('S-905')).toBe(mevcutId);
    const k = await ham(mevcutId);
    expect(k.external_ref).toBe('S-905');
    expect(k.phone_last4).toBe('0055');
  });

  it('olası tekrarda hedef kayıt bulunamazsa satır sebebiyle atlanır', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [
      satir({ rowNo: 9, firstName: 'Ahmet', lastName: 'Yılmaz', externalRef: 'S-906', phone: '0532 000 00 66' }),
    ]);

    // Aday listesinde olmayan bir kimlik: sistem tahminle kayıt açmaz, satırı atlar
    const sonuc = await uygula(oturum, p.id, {
      decisions: { 9: { action: 'update', targetId: '99999999' } },
    });

    expect(sonuc).toMatchObject({ added: 0, updated: 0, skipped: 1 });
    expect(sonuc.skippedRows[0]).toMatchObject({ rowNo: 9 });
    expect(sonuc.skippedRows[0].reason).toContain('bulunamadı');
    expect(await kisiBul('S-906')).toBeNull();
  });

  it('uygulanmış parti ikinci kez uygulanamaz: 409', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [satir()]);
    await uygula(oturum, p.id);

    const res = await sunucu
      .post(`/api/imports/${p.id}/commit`)
      .set('Cookie', oturum)
      .set('Idempotency-Key', 'baska-anahtar')
      .send({ mode: 'upsert', decisions: {}, deactivateMissing: null })
      .expect(409);
    expect(res.body.code).toBe('IMPORT_ALREADY_APPLIED');
  });
});

describe('dosyada olmayanları pasife alma', () => {
  it('sayıyı kilitli kayıtları saymadan verir', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [satir()]);

    const res = await sunucu
      .get(`/api/imports/${p.id}/missing?unitId=${kokId}&type=`)
      .set('Cookie', oturum)
      .expect(200);

    // Kurguda iki kişi var: mevcut (dosyada yok) ve kilitli (entegrasyon, sayılmaz).
    expect(res.body.count).toBe(1);
  });

  it('onaylanırsa dosyada olmayanı pasife alır, entegrasyon kaydına dokunmaz', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [satir()]);
    const sonuc = await uygula(oturum, p.id, {
      deactivateMissing: { unitId: kokId, type: '' },
    });

    expect(sonuc).toMatchObject({ added: 1, deactivated: 1 });
    expect((await ham(mevcutId)).status).toBe('passive');
    expect((await ham(kilitliId)).status).toBe('active');

    const g = await gecmis(mevcutId);
    expect(g.at(-1)).toMatchObject({ field: 'status', old_value: 'active', new_value: 'passive' });
    expect(g.at(-1)!.reason).toContain('dosyada yok');
  });

  it('onaylanmazsa kimse pasife alınmaz', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [satir()]);
    const sonuc = await uygula(oturum, p.id);

    expect(sonuc.deactivated).toBe(0);
    expect((await ham(mevcutId)).status).toBe('active');
  });
});

describe('Excel ile pasife alma sihirbazı', () => {
  it('bulunamayan, zaten pasif, kilitli ve dosyada tekrar eden satırları ayırır', async () => {
    const oturum = await giris(AKTARAN);
    const pasifId = await kisiTohumla({
      unitId: uretimId,
      firstName: 'Zaten',
      lastName: 'Pasif',
      phone: '+905551230003',
      externalRef: 'S-PAS',
      passive: true,
    });
    expect(pasifId).toBeTruthy();

    const res = await sunucu
      .post('/api/imports/deactivate/preview')
      .set('Cookie', oturum)
      .send({
        fileName: 'ayrilanlar.xlsx',
        key: 'externalRef',
        values: [
          { rowNo: 2, value: 'S-100' }, // pasife alınacak
          { rowNo: 3, value: 'S-100' }, // dosyada tekrar
          { rowNo: 4, value: 'YOK-1' }, // bulunamadı
          { rowNo: 5, value: 'ENT001' }, // entegrasyon: kaynağında kapatılmalı
          { rowNo: 6, value: 'S-PAS' }, // zaten pasif
        ],
      })
      .expect(200);

    expect(res.body.toDeactivate).toEqual([{ rowNo: 2, name: 'Ahmet Yılmaz', unit: 'Üretim' }]);
    expect(res.body.duplicateInFile).toEqual([{ rowNo: 3, value: 'S-100' }]);
    expect(res.body.notFound).toEqual([{ rowNo: 4, value: 'YOK-1' }]);
    expect(res.body.lockedSource).toEqual([{ rowNo: 5, name: 'Kilitli Kayıt' }]);
    expect(res.body.alreadyInactive).toBe(1);

    const uygulandi = await sunucu
      .post(`/api/imports/deactivate/${res.body.id}/commit`)
      .set('Cookie', oturum)
      .set('Idempotency-Key', 'pasife-al-1')
      .expect(200);

    expect(uygulandi.body).toEqual({ deactivated: 1 });
    expect((await ham(mevcutId)).status).toBe('passive');
    expect((await denetim('person.bulkDeactivate'))[0]?.meta).toMatchObject({ deactivated: 1 });
  });

  it('ada göre eşleştirir: tek kişi uyuyorsa pasife alır', async () => {
    const oturum = await giris(AKTARAN);
    const res = await sunucu
      .post('/api/imports/deactivate/preview')
      .set('Cookie', oturum)
      .send({
        fileName: 'ayrilanlar.xlsx',
        key: 'name',
        values: [{ rowNo: 2, value: 'ahmet yilmaz' }], // Türkçe harf ve büyük/küçük duyarsız
      })
      .expect(200);

    expect(res.body.toDeactivate).toEqual([{ rowNo: 2, name: 'Ahmet Yılmaz', unit: 'Üretim' }]);
    expect(res.body.ambiguous).toEqual([]);

    const uygulandi = await sunucu
      .post(`/api/imports/deactivate/${res.body.id}/commit`)
      .set('Cookie', oturum)
      .set('Idempotency-Key', 'ada-gore-1')
      .expect(200);
    expect(uygulandi.body).toEqual({ deactivated: 1 });
    expect((await ham(mevcutId)).status).toBe('passive');
  });

  it('aynı ada iki kişi uyuyorsa PASİFE ALMAZ, belirsiz listesine koyar', async () => {
    const oturum = await giris(AKTARAN);
    const ikizId = await kisiTohumla({
      unitId: satisId,
      firstName: 'Ahmet',
      lastName: 'Yılmaz',
      phone: '+905551230009',
      externalRef: 'S-IKIZ',
    });

    const res = await sunucu
      .post('/api/imports/deactivate/preview')
      .set('Cookie', oturum)
      .send({ fileName: 'ayrilanlar.xlsx', key: 'name', values: [{ rowNo: 2, value: 'Ahmet Yılmaz' }] })
      .expect(200);

    expect(res.body.toDeactivate).toEqual([]);
    expect(res.body.ambiguous).toHaveLength(1);
    expect(res.body.ambiguous[0].matches.map((m: { unit: string }) => m.unit).sort()).toEqual(['Satış', 'Üretim']);

    // Uygulanacak satır yok: ikisi de aktif kalır.
    const uygulandi = await sunucu
      .post(`/api/imports/deactivate/${res.body.id}/commit`)
      .set('Cookie', oturum)
      .set('Idempotency-Key', 'belirsiz-1')
      .expect(200);
    expect(uygulandi.body).toEqual({ deactivated: 0 });
    expect((await ham(mevcutId)).status).toBe('active');
    expect((await ham(ikizId)).status).toBe('active');
  });

  it('birim kolonu belirsizliği çözer', async () => {
    const oturum = await giris(AKTARAN);
    await kisiTohumla({
      unitId: satisId,
      firstName: 'Ahmet',
      lastName: 'Yılmaz',
      phone: '+905551230010',
      externalRef: 'S-IKIZ2',
    });

    const res = await sunucu
      .post('/api/imports/deactivate/preview')
      .set('Cookie', oturum)
      .send({
        fileName: 'ayrilanlar.xlsx',
        key: 'name',
        values: [{ rowNo: 2, value: 'Ahmet Yılmaz', unit: 'Üretim' }],
      })
      .expect(200);

    expect(res.body.ambiguous).toEqual([]);
    expect(res.body.toDeactivate).toEqual([{ rowNo: 2, name: 'Ahmet Yılmaz', unit: 'Üretim' }]);
  });

  it('ada göre eşleştirmede kapsam dışı kişi bulunamadı sayılır', async () => {
    const oturum = await giris(AKTARAN);
    await kisiTohumla({
      unitId: disBirimId,
      firstName: 'Dışarıdaki',
      lastName: 'Kişi',
      phone: '+905551230011',
      externalRef: 'S-DIS',
    });

    const res = await sunucu
      .post('/api/imports/deactivate/preview')
      .set('Cookie', oturum)
      .send({ fileName: 'ayrilanlar.xlsx', key: 'name', values: [{ rowNo: 2, value: 'Dışarıdaki Kişi' }] })
      .expect(200);

    expect(res.body.notFound).toEqual([{ rowNo: 2, value: 'Dışarıdaki Kişi' }]);
    expect(res.body.toDeactivate).toEqual([]);
  });
});

describe('dosya düzenleri, geçmiş ve rapor', () => {
  it('düzeni kaydeder, aynı adla ikinci kayıtta üstüne yazar', async () => {
    const oturum = await giris(AKTARAN);
    const govde = {
      name: 'İK dosyası',
      headers: ['Personel No', 'Adı Soyadı'],
      columns: { 'Personel No': 'externalRef', 'Adı Soyadı': 'fullName' },
      values: {},
    };
    const ilk = await sunucu.post('/api/imports/layouts').set('Cookie', oturum).send(govde).expect(201);
    expect(ilk.body).toMatchObject({ name: 'İK dosyası' });
    expect(ilk.body.by).toBe('E2E Aktarımcı');

    await sunucu
      .post('/api/imports/layouts')
      .set('Cookie', oturum)
      .send({ ...govde, headers: ['Personel No', 'Adı Soyadı', 'GSM'] })
      .expect(201);

    const liste = await sunucu.get('/api/imports/layouts').set('Cookie', oturum).expect(200);
    expect(liste.body).toHaveLength(1);
    expect(liste.body[0].headers).toHaveLength(3);
  });

  it('geçmişte yalnız uygulanmış partiler görünür, rapor satır sonuçlarını verir', async () => {
    const oturum = await giris(AKTARAN);
    const bekleyen = await onizleme(oturum, [satir({ externalRef: 'S-905' })]);
    const p = await onizleme(oturum, [
      satir({ rowNo: 2, externalRef: 'S-906', phone: '0532 000 00 66' }),
      satir({ rowNo: 3, phone: '0212 000 00 00', externalRef: 'S-907' }),
    ]);
    await uygula(oturum, p.id);

    const liste = await sunucu.get('/api/imports').set('Cookie', oturum).expect(200);
    const kimlikler = liste.body.map((x: { id: string }) => x.id);
    expect(kimlikler).toContain(p.id);
    // Onaylanmamış önizleme geçmişte yok.
    expect(kimlikler).not.toContain(bekleyen.id);
    expect(liste.body[0]).toMatchObject({ fileName: 'personel.xlsx', by: 'E2E Aktarımcı', kind: 'import', status: 'partial' });

    const rapor = await sunucu.get(`/api/imports/${p.id}/report`).set('Cookie', oturum).expect(200);
    expect(rapor.body.rows).toEqual([
      { rowNo: 2, result: 'Eklendi' },
      { rowNo: 3, result: expect.stringContaining('Hata:') },
    ]);
  });
});
