// Kişi uçlarının uçtan uca testleri: gerçek Nest uygulaması, gerçek PostgreSQL,
// gerçek HTTP istekleri. Sözleşme: frontend/packages/api/src/people.ts
//
// Çalıştırma: npm run test:e2e   (DATABASE_URL ve APP_ENCRYPTION_KEY .env'den gelir)
//
// Kendi kiracısını ('e2e-people') kurar. Her testten önce bütün kişiler, geçmişleri,
// birim atamaları ve grup üyelikleri silinip sabit kurgu yeniden kurulur; böylece
// testler birbirinin bıraktığı numaraya/sicile takılmaz.
// Kullanıcılar ve denetim kayıtları SİLİNMEZ: audit.log değiştirilemez bir tablodur.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
import type { NestExpressApplication } from '@nestjs/platform-express';
import { generateSync } from 'otplib';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LoginRateLimitGuard } from '../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../src/modules/auth/lib/password.js';
import { PeopleCryptoService } from '../../../src/modules/people/services/people-crypto.service.js';
import { cerez, rolYaz } from '../../helpers/e2e.js';
import { E2eUygulama } from '../../helpers/e2e-app.js';

/** Süper yönetici: kapsam sınırı yok, her izni var (TOTP kurulu değil). */
const ADMIN = 'e2e-people-admin@ozbag.local';
/** people.manage: kapsamı kök birimin alt ağacı. Telefonu açma izni YOK. */
const YONETICI = 'e2e-people-manager@ozbag.local';
/** people.manage + people.revealPhone: hassas izin, TOTP kurar. */
const ACAN = 'e2e-people-revealer@ozbag.local';
/** Yalnız rapor izni: kişi listesini hiç göremez. */
const OKUR = 'e2e-people-reader@ozbag.local';
const PAROLA = 'E2eParola123';

const KOK_PATH = 'e2e_people_kok';
/** Kapsam dışı kök: YONETICI'nin kapsamı KOK_PATH alt ağacı olduğu için burayı görmez. */
const DIS_PATH = 'e2e_people_dis';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let sifre: PeopleCryptoService;

let tenantId: string;
let acanId: string;
let kokId: string;
let uretimId: string;
let satisId: string;
/** Pasif birim: kişi eklenemez, pasif kişi buradan aktifleştirilemez. */
let pasifBirimId: string;
/** Kapsam dışı birim (ayrı kök). */
let disBirimId: string;
let statikGrupId: string;
let dinamikGrupId: string;
let turId: string;

/** Kurguda sabit duran kayıtlar; her beforeEach'te yeniden kurulur. */
let kilitliId: string;
let disKisiId: string;
const KILITLI_TEL = '+905551110011';
const DIS_TEL = '+905551110022';

async function giris(email: string): Promise<string> {
  const res = await sunucu
    .post('/api/auth/login')
    .send({ email, password: PAROLA })
    .expect(200);
  return cerez(res);
}

/** Sözleşmedeki PersonBody; testler yalnız değişen alanı verir. */
function govde(ustu: Record<string, unknown> = {}) {
  return {
    type: 'employee',
    firstName: 'Yeni',
    lastName: 'Kişi',
    phone: '0532 000 00 01',
    email: '',
    externalRef: '',
    unitId: uretimId,
    smsOk: true,
    whatsappOk: false,
    groupIds: [],
    ...ustu,
  };
}

async function kisiEkle(oturum: string, alanlar: Record<string, unknown> = {}): Promise<string> {
  const res = await sunucu
    .post('/api/people')
    .set('Cookie', oturum)
    .send(govde(alanlar))
    .expect(201);
  return res.body.id as string;
}

/** Sürüm damgası (updated_at): düzenlemede gövdeye konur. */
async function surum(oturum: string, id: string): Promise<string> {
  const res = await sunucu.get(`/api/people/${id}`).set('Cookie', oturum).expect(200);
  return res.body.version as string;
}

/**
 * Kişiyi doğrudan veritabanına yazar: API'nin yazamadığı durumlar için
 * (entegrasyon kaynağı, kapsam dışı birim, pasif kayıt).
 */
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
  // Ham SQL'le açılan kişi de rol taşır: "type" artık rollerin ilkinden türüyor.
  await pool.query(
    `INSERT INTO people.person_roles (person_id, role_id)
     SELECT $1::bigint, id FROM people.roles WHERE tenant_id = $2 AND code = 'employee'`,
    [id, tenantId],
  );
  await pool.query(
    `INSERT INTO people.unit_assignments (person_id, unit_id, valid_from) VALUES ($1,$2,now())`,
    [id, veri.unitId],
  );
  return id;
}

/** ACAN için TOTP kurar, yeniden girip kodla tamamlar: step-up penceresi açık oturum. */
async function totpliGiris(): Promise<{ c: string; secret: string }> {
  const ilk = await sunucu
    .post('/api/auth/login')
    .send({ email: ACAN, password: PAROLA })
    .expect(200);
  const c0 = cerez(ilk);

  const kurulum = await sunucu.post('/api/auth/totp/setup').set('Cookie', c0).expect(200);
  const secret = kurulum.body.secret as string;
  await sunucu
    .post('/api/auth/totp/confirm')
    .set('Cookie', c0)
    .send({ code: generateSync({ secret }) })
    .expect(200);
  // Onay o 30 saniyelik adımı harcar; testte beklemek yerine sıfırlanıyor.
  await pool.query('UPDATE iam.user_totp SET last_step = NULL WHERE user_id = $1', [acanId]);
  await sunucu.post('/api/auth/logout').set('Cookie', c0).expect(204);

  const ikinci = await sunucu
    .post('/api/auth/login')
    .send({ email: ACAN, password: PAROLA })
    .expect(200);
  const c = cerez(ikinci);
  await sunucu
    .post('/api/auth/totp')
    .set('Cookie', c)
    .send({ code: generateSync({ secret }) })
    .expect(200);
  return { c, secret };
}

/** Oturumun step-up zamanını geriye çeker: süre dolmuş gibi olur. */
async function stepupEskit(c: string, dakika = 10): Promise<void> {
  await pool.query(
    `UPDATE iam.sessions SET stepup_at = now() - ($2 || ' minutes')::interval WHERE id = $1`,
    [c.split('=')[1], dakika],
  );
}

async function totpSil(): Promise<void> {
  await pool.query('DELETE FROM iam.totp_recovery_codes WHERE user_id = $1', [acanId]);
  await pool.query('DELETE FROM iam.user_totp WHERE user_id = $1', [acanId]);
}

/** Kişinin veritabanındaki ham satırı (şifreleme ve kolon kontrolleri için). */
async function ham(id: string) {
  const r = await pool.query(
    `SELECT first_name, last_name, people.primary_role(id) AS type, unit_id::text AS unit_id, external_ref, status,
            phone_last4, sms_ok, wa_ok, email_ok, source,
            (phone_enc IS NOT NULL) AS tel_sifreli, (email_enc IS NOT NULL) AS eposta_sifreli,
            (email_bidx IS NOT NULL) AS eposta_indeksli,
            encode(phone_enc, 'escape') AS tel_ham
       FROM people.persons WHERE id = $1`,
    [id],
  );
  return r.rows[0]!;
}

/** Kişinin açık (kapanmamış) birim ataması. */
async function acikAtama(id: string): Promise<string | null> {
  const r = await pool.query<{ unit_id: string }>(
    `SELECT unit_id::text AS unit_id FROM people.unit_assignments
      WHERE person_id = $1 AND valid_to IS NULL`,
    [id],
  );
  return r.rows[0]?.unit_id ?? null;
}

async function denetim(action: string, subjectId?: string) {
  const r = await pool.query<{ action: string; meta: Record<string, string> | null; subject_id: string | null }>(
    `SELECT action, meta, subject_id FROM audit.log
      WHERE tenant_id = $1 AND action = $2 ${subjectId ? 'AND subject_id = $3' : ''}
      ORDER BY id DESC LIMIT 5`,
    subjectId ? [tenantId, action, subjectId] : [tenantId, action],
  );
  return r.rows;
}

beforeAll(async () => {
  const e2e = await E2eUygulama.baslat({ logger: ['error'], pool: false });
  const modul = e2e.modul;
  app = e2e.app;
  sunucu = e2e.sunucu;
  hizSiniri = modul.get(LoginRateLimitGuard, { strict: false });
  sifre = modul.get(PeopleCryptoService, { strict: false });
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await veriKur();
});

afterAll(async () => {
  await totpSil();
  await pool?.end();
  await app?.close();
});

beforeEach(async () => {
  hizSiniri.sifirla();
  await totpSil();
  await kisileriTemizle();

  // Sabit kurgu: entegrasyondan gelen kilitli kayıt ve kapsam dışı bir kişi.
  kilitliId = await kisiTohumla({
    unitId: uretimId,
    firstName: 'Kilitli',
    lastName: 'Kayıt',
    phone: KILITLI_TEL,
    externalRef: 'ENT001',
    source: 'integration',
  });
  disKisiId = await kisiTohumla({
    unitId: disBirimId,
    firstName: 'Kapsam',
    lastName: 'Dışı',
    phone: DIS_TEL,
    externalRef: 'DIS001',
  });
});

async function kisileriTemizle(): Promise<void> {
  const k = `(SELECT id FROM people.persons WHERE tenant_id = ${Number(tenantId)})`;
  await pool.query(`DELETE FROM people.group_members WHERE person_id IN ${k}`);
  await pool.query(`DELETE FROM people.person_history WHERE person_id IN ${k}`);
  await pool.query(`DELETE FROM people.unit_assignments WHERE person_id IN ${k}`);
  await pool.query('DELETE FROM people.persons WHERE tenant_id = $1', [tenantId]);
}

/** Test kiracısı, izinler, birimler, gruplar, dört kullanıcı ve rol atamaları. */
async function veriKur(): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');

    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Kişiler','e2e-people')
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

    turId = (
      await c.query(
        `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-p-dept','E2E Departman','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;

    const birimKur = async (
      kod: string,
      ad: string,
      yol: string,
      ustId: string | null,
    ) =>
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

    kokId = await birimKur('E2EPKOK', 'E2E Kök', KOK_PATH, null);
    uretimId = await birimKur('E2EPURT', 'Üretim', `${KOK_PATH}.uretim`, kokId);
    satisId = await birimKur('E2EPSAT', 'Satış', `${KOK_PATH}.satis`, kokId);
    pasifBirimId = await birimKur('E2EPPAS', 'Kapalı Şube', `${KOK_PATH}.kapali`, kokId);
    disBirimId = await birimKur('E2EPDIS', 'E2E Dış Kök', DIS_PATH, null);

    // Pasif birim: kişi eklenemez, pasif kişi buradan aktifleştirilemez.
    await c.query(
      `UPDATE org.units SET status = 'passive', deactivated_at = now() WHERE id = $1`,
      [pasifBirimId],
    );

    const grupKur = async (ad: string, dinamik: boolean) =>
      (
        await c.query(
          `INSERT INTO people.groups (tenant_id, name, is_dynamic, rule) VALUES ($1,$2,$3,$4)
           ON CONFLICT (tenant_id, name) DO UPDATE SET is_dynamic = EXCLUDED.is_dynamic
           RETURNING id`,
          [tenantId, ad, dinamik, dinamik ? JSON.stringify({ type: 'employee' }) : null],
        )
      ).rows[0].id as string;

    statikGrupId = await grupKur('E2E Statik Grup', false);
    dinamikGrupId = await grupKur('E2E Dinamik Grup', true);

    const kullaniciKur = async (email: string, ad: string, superAdmin: boolean) => {
      const v = await c.query('SELECT id FROM iam.users WHERE tenant_id=$1 AND lower(email)=lower($2)', [
        tenantId,
        email,
      ]);
      if (v.rows[0]) {
        await c.query(
          `UPDATE iam.users SET name=$2, password=$3, is_super_admin=$4, status='active',
                  deactivated_at=NULL, failed_login_count=0, locked_until=NULL,
                  must_change_password=false WHERE id=$1`,
          [v.rows[0].id, ad, ozet, superAdmin],
        );
        return v.rows[0].id as string;
      }
      const r = await c.query(
        `INSERT INTO iam.users (tenant_id, name, email, password, is_super_admin)
         VALUES ($1,$2,$3,$4,$5) RETURNING id`,
        [tenantId, ad, email, ozet, superAdmin],
      );
      return r.rows[0].id as string;
    };

    const adminId = await kullaniciKur(ADMIN, 'E2E Kişi Admini', true);
    const yoneticiId = await kullaniciKur(YONETICI, 'E2E Rehber Sorumlusu', false);
    acanId = await kullaniciKur(ACAN, 'E2E Numara Açan', false);
    const okurId = await kullaniciKur(OKUR, 'E2E Kişi Okuru', false);

    const rolKur = (ad: string, izinler: string[]) => rolYaz(c, tenantId, ad, izinler);

    const yoneticiRol = await rolKur('E2E Kişi Yönet', ['people.manage']);
    const acanRol = await rolKur('E2E Kişi Aç', ['people.manage', 'people.revealPhone']);
    const okurRol = await rolKur('E2E Kişi Oku', ['report.view']);

    const atama = async (userId: string, rolId: string) => {
      await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [userId]);
      await c.query(
        `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
         VALUES ($1,$2,$3,$4::ltree,true,$5)`,
        [userId, rolId, kokId, KOK_PATH, adminId],
      );
      await c.query('DELETE FROM iam.special_grants WHERE user_id=$1', [userId]);
    };

    await atama(yoneticiId, yoneticiRol);
    await atama(acanId, acanRol);
    await atama(okurId, okurRol);

    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

describe('liste ve okuma', () => {
  it('oturumsuz 401 UNAUTHENTICATED', async () => {
    const res = await sunucu.get('/api/people').expect(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
  });

  it('izni olmayan kullanıcı listeyi göremez: 403 FORBIDDEN', async () => {
    const oturum = await giris(OKUR);
    const res = await sunucu.get('/api/people').set('Cookie', oturum).expect(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });

  it('liste telefonu MASKELİ verir ve izin bayraklarını döner', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu.get('/api/people').set('Cookie', oturum).expect(200);

    expect(res.body.pageSize).toBe(25);
    // Telefonu açma izni yok: ekran "Göster" düğmesini çizmeyecek.
    expect(res.body.canRevealPhone).toBe(false);
    const satir = res.body.items.find((p: { id: string }) => p.id === kilitliId);
    expect(satir.phoneMasked).toBe('•••• 0011');
    expect(satir).not.toHaveProperty('phone');
    expect(satir.source).toBe('integration');
  });

  it('kapsam dışı kişi listede yok, süper yönetici görür', async () => {
    const yonetici = await giris(YONETICI);
    const a = await sunucu.get('/api/people').set('Cookie', yonetici).expect(200);
    expect(a.body.items.some((p: { id: string }) => p.id === disKisiId)).toBe(false);

    const admin = await giris(ADMIN);
    const b = await sunucu.get('/api/people').set('Cookie', admin).expect(200);
    expect(b.body.items.some((p: { id: string }) => p.id === disKisiId)).toBe(true);
  });

  it('kişi türü sınırı: "yalnız müşteri" yönetici yalnız müşterileri görür, çalışan açamaz', async () => {
    const admin = await giris(ADMIN);
    const calisan = await kisiEkle(admin, { phone: '0532 404 00 01', firstName: 'Tür', lastName: 'Çalışan' });
    const musteri = await kisiEkle(admin, { type: 'customer', phone: '0532 404 00 02', firstName: 'Tür', lastName: 'Müşteri' });
    const yoneticiId = (await pool.query(`SELECT id FROM iam.users WHERE lower(email) = lower($1)`, [YONETICI])).rows[0].id;
    await pool.query(`UPDATE iam.role_assignments SET person_types = '{customer}' WHERE user_id = $1`, [yoneticiId]);
    try {
      const o = await giris(YONETICI);
      const ids = (await sunucu.get('/api/people').set('Cookie', o).expect(200)).body.items.map((p: { id: string }) => p.id);
      expect(ids).toContain(musteri);
      expect(ids).not.toContain(calisan);
      await sunucu.get(`/api/people/${calisan}`).set('Cookie', o).expect(404);
      const r = await sunucu.post('/api/people').set('Cookie', o).send(govde({ phone: '0532 404 00 03' })).expect(422);
      expect(r.body.fields).toEqual({ roles: 'scope' });
      await kisiEkle(o, { type: 'customer', phone: '0532 404 00 04', firstName: 'Yeni', lastName: 'Müşteri' });
    } finally {
      await pool.query(`UPDATE iam.role_assignments SET person_types = NULL WHERE user_id = $1`, [yoneticiId]);
    }
  });

  it('kapsam dışı kişinin kartı 404 ("var ama göremiyorsun" denmez)', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu.get(`/api/people/${disKisiId}`).set('Cookie', oturum).expect(404);
    expect(res.body.code).toBe('PERSON_NOT_FOUND');
  });

  it('arama Türkçe harfe duyarsız, son 4 haneyle de bulur', async () => {
    const oturum = await giris(YONETICI);
    await kisiEkle(oturum, { firstName: 'Ayşe', lastName: 'Yılmaz', phone: '0532 111 45 67' });

    const ara = async (q: string) =>
      (await sunucu.get(`/api/people?q=${encodeURIComponent(q)}`).set('Cookie', oturum).expect(200))
        .body.items.length;

    expect(await ara('ayse')).toBe(1);
    expect(await ara('AYŞE')).toBe(1);
    expect(await ara('yilmaz')).toBe(1);
    expect(await ara('4567')).toBe(1);
    // LIKE jokeri kaçırılır: '%' bütün listeyi açmaz.
    expect(await ara('%')).toBe(0);
  });

  it('süzgeçler: tür, birim (alt birimler dahil), kaynak, durum, telefon', async () => {
    const oturum = await giris(YONETICI);
    await kisiEkle(oturum, { firstName: 'Satışta', unitId: satisId, phone: '0532 222 00 01' });

    const say = async (qs: string) =>
      (await sunucu.get(`/api/people?${qs}`).set('Cookie', oturum).expect(200)).body.total;

    expect(await say(`unitId=${satisId}`)).toBe(1);
    // Kök birim: alt birimlerdeki herkes sayılır (kilitli kayıt + Satış'taki).
    expect(await say(`unitId=${kokId}`)).toBe(2);
    expect(await say('source=integration')).toBe(1);
    expect(await say('source=manual')).toBe(1);
    expect(await say('type=customer')).toBe(0);
    expect(await say('phone=yes')).toBe(2);
    expect(await say('phone=no')).toBe(0);
  });

  it('dışa aktarma telefonu maskeli verir ve denetim kaydına yazar', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu.get('/api/people/export').set('Cookie', oturum).expect(200);

    expect(res.body.items[0].phoneMasked).toMatch(/^•••• \d{4}$/);
    expect(res.body.items[0]).not.toHaveProperty('phone');
    const kayit = await denetim('peopleExported');
    expect(kayit[0]!.meta).toMatchObject({ rows: String(res.body.items.length) });
  });

  it('entegrasyon kaydı locked:true gelir', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu.get(`/api/people/${kilitliId}`).set('Cookie', oturum).expect(200);
    expect(res.body.locked).toBe(true);
    expect(res.body.version).toBe(res.body.updatedAt);
  });
});

describe('kaydetme öncesi kontrol (check)', () => {
  it('ad Türkçe kurala göre düzeltilir, numara tek biçime çevrilir', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .post('/api/people/check')
      .set('Cookie', oturum)
      .send(govde({ firstName: 'aHMET', lastName: 'yILMAZ', phone: '532 123 45 67' }))
      .expect(200);

    expect(res.body.normalized).toEqual({
      firstName: 'Ahmet',
      lastName: 'Yılmaz',
      phone: '+905321234567',
    });
    expect(res.body.conflicts).toEqual([]);
    expect(res.body.phoneInvalid).toBe(false);
  });

  it('geçersiz numara phoneInvalid döner', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .post('/api/people/check')
      .set('Cookie', oturum)
      .send(govde({ phone: '123' }))
      .expect(200);
    expect(res.body.phoneInvalid).toBe(true);
    expect(res.body.normalized.phone).toBeNull();
  });

  it('aynı numara kesin çakışma', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .post('/api/people/check')
      .set('Cookie', oturum)
      .send(govde({ phone: KILITLI_TEL }))
      .expect(200);

    expect(res.body.conflicts).toHaveLength(1);
    expect(res.body.conflicts[0]).toMatchObject({
      field: 'phone',
      person: { id: kilitliId, name: 'Kilitli Kayıt', unit: 'Üretim', phoneLast4: '0011' },
    });
  });

  it('KAPSAM DIŞI kayıtla çakışmada kimlik gizlenir, son 4 hane verilir', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .post('/api/people/check')
      .set('Cookie', oturum)
      .send(govde({ phone: DIS_TEL }))
      .expect(200);

    expect(res.body.conflicts).toHaveLength(1);
    // Görmeye yetkisi olmayan kişinin adı/birimi sızdırılmaz; kullanıcı yine de
    // neden kaydedemediğini anlar.
    expect(res.body.conflicts[0].person).toMatchObject({
      id: '',
      name: '',
      unit: '',
      phoneLast4: '0022',
    });
  });

  it('aynı sicil/cari kod kesin çakışma (boşluk ve küçük harf duyarsız)', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .post('/api/people/check')
      .set('Cookie', oturum)
      .send(govde({ phone: '0532 999 99 99', externalRef: 'ent 001' }))
      .expect(200);
    expect(res.body.conflicts[0]).toMatchObject({ field: 'externalRef' });
  });

  it('aynı birimde aynı ad: olası tekrar (uyarı)', async () => {
    const oturum = await giris(YONETICI);
    await kisiEkle(oturum, { firstName: 'Mehmet', lastName: 'Demir', phone: '0532 333 00 01' });

    const res = await sunucu
      .post('/api/people/check')
      .set('Cookie', oturum)
      .send(govde({ firstName: 'MEHMET', lastName: 'demir', phone: '0532 333 00 02' }))
      .expect(200);

    expect(res.body.conflicts).toEqual([]);
    expect(res.body.similar).toHaveLength(1);
    expect(res.body.similar[0].name).toBe('Mehmet Demir');
  });

  it('başka birimde aynı ad uyarı vermez', async () => {
    const oturum = await giris(YONETICI);
    await kisiEkle(oturum, { firstName: 'Mehmet', lastName: 'Demir', phone: '0532 333 00 01' });

    const res = await sunucu
      .post('/api/people/check')
      .set('Cookie', oturum)
      .send(govde({ firstName: 'Mehmet', lastName: 'Demir', unitId: satisId, phone: '0532 333 00 02' }))
      .expect(200);
    expect(res.body.similar).toEqual([]);
  });

  it('aynı kişi pasif duruyorsa inactive döner (yeni kayıtta)', async () => {
    const oturum = await giris(YONETICI);
    const pasifId = await kisiTohumla({
      unitId: uretimId,
      firstName: 'Eski',
      lastName: 'Çalışan',
      phone: '+905554440044',
      passive: true,
    });

    const res = await sunucu
      .post('/api/people/check')
      .set('Cookie', oturum)
      .send(govde({ phone: '0555 444 00 44' }))
      .expect(200);

    // Pasif kayıtta numara engel değil (tekillik yalnız aktifleri kapsar): kullanıcıya
    // "aktifleştirilsin mi?" diye sorulur.
    expect(res.body.conflicts).toEqual([]);
    expect(res.body.inactive).toMatchObject({ id: pasifId, name: 'Eski Çalışan', active: false });
  });

  it('düzenlemede kimlik kuralları', async () => {
    const oturum = await giris(YONETICI);
    const id = await kisiEkle(oturum, {
      firstName: 'Zeynep',
      lastName: 'Kaya',
      phone: '0532 444 00 01',
    });
    const kontrol = async (alanlar: Record<string, unknown>) =>
      (
        await sunucu
          .post(`/api/people/check?id=${id}`)
          .set('Cookie', oturum)
          .send(govde({ firstName: 'Zeynep', lastName: 'Kaya', phone: '', ...alanlar }))
          .expect(200)
      ).body.identity;

    expect(await kontrol({})).toBeNull();
    // Tür değişimi artık kimlik engeli DEĞİL: çoklu rolle kişi hem çalışan hem müşteri
    // olabiliyor, tür değiştirmek rol ekliyor (bkz. person-roles-api.e2e-spec.ts).
    expect(await kontrol({ type: 'customer' })).toBeNull();
    expect(await kontrol({ lastName: 'Demir' })).toBe('reasonRequired');
    expect(await kontrol({ lastName: 'Demir', reason: 'Evlilik' })).toBeNull();
    expect(await kontrol({ lastName: 'Demir', phone: '0532 444 00 09', reason: 'Evlilik' })).toBe(
      'blocked',
    );
    // Telefon alanı boşken "telefon değişti" sayılmaz.
    expect(await kontrol({ lastName: 'Demir', phone: '', reason: 'Evlilik' })).toBeNull();
  });

  it('düzenlemede telefon alanı boşsa yanıtta kayıtlı numara GERİ VERİLMEZ', async () => {
    const oturum = await giris(YONETICI);
    const id = await kisiEkle(oturum, { phone: '0532 777 00 01' });
    const res = await sunucu
      .post(`/api/people/check?id=${id}`)
      .set('Cookie', oturum)
      .send(govde({ phone: '' }))
      .expect(200);

    // Yoksa "Telefonu açık görme" izni bu uçtan atlatılabilirdi.
    expect(res.body.normalized.phone).toBeNull();
  });
});

describe('kişi ekleme', () => {
  it('ekler: ad düzeltilir, sicil normalleşir, numara şifreli saklanır', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send(
        govde({
          firstName: '  aHMET  ',
          lastName: 'yILMAZ',
          phone: '0532 123 45 67',
          externalRef: 'sc 1001',
          email: 'ahmet@ozbag.local',
          groupIds: [statikGrupId, dinamikGrupId, '999999'],
        }),
      )
      .expect(201);

    expect(res.body).toMatchObject({
      firstName: 'Ahmet',
      lastName: 'Yılmaz',
      externalRef: 'SC1001',
      phoneMasked: '•••• 4567',
      source: 'manual',
      active: true,
      locked: false,
      email: 'ahmet@ozbag.local',
    });
    // Dinamik grup üyelik tutmaz, tanınmayan kimlik atlanır: yalnız statik grup kalır.
    expect(res.body.groupIds).toEqual([statikGrupId]);

    const satir = await ham(res.body.id);
    expect(satir.tel_sifreli).toBe(true);
    expect(satir.eposta_sifreli).toBe(true);
    // 053: e-posta kör indeksi de yazılır (e-posta daveti alıcısı); izin varsayılan açık
    expect(satir.eposta_indeksli).toBe(true);
    expect(satir.email_ok).toBe(true);
    expect(satir.phone_last4).toBe('4567');
    // Numara hiçbir yerde düz metin durmaz.
    expect(String(satir.tel_ham)).not.toContain('5321234567');

    // Birim geçmişi açılır.
    expect(await acikAtama(res.body.id)).toBe(uretimId);
  });

  it('telefon zorunlu, geçersiz numara ve bozuk e-posta 422', async () => {
    const oturum = await giris(YONETICI);
    const hata = async (alanlar: Record<string, unknown>) =>
      (await sunucu.post('/api/people').set('Cookie', oturum).send(govde(alanlar)).expect(422)).body;

    expect(await hata({ phone: '' })).toMatchObject({ fields: { phone: 'required' } });
    expect(await hata({ phone: '123' })).toMatchObject({ fields: { phone: 'invalid' } });
    expect(await hata({ phone: '0212 123 45 67' })).toMatchObject({ fields: { phone: 'invalid' } });
    expect(await hata({ email: 'bozuk' })).toMatchObject({ fields: { email: 'invalid' } });
  });

  it('kapsam dışı ve PASİF birime kişi eklenemez: 422 UNIT_OUT_OF_SCOPE', async () => {
    const oturum = await giris(YONETICI);
    for (const unitId of [disBirimId, pasifBirimId, '999999']) {
      const res = await sunucu
        .post('/api/people')
        .set('Cookie', oturum)
        .send(govde({ unitId, phone: '0532 888 00 01' }))
        .expect(422);
      expect(res.body.code).toBe('UNIT_OUT_OF_SCOPE');
    }
  });

  it('çakışan numara 409 PERSON_CONFLICT, kayıt açılmaz', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send(govde({ phone: KILITLI_TEL }))
      .expect(409);
    expect(res.body.code).toBe('PERSON_CONFLICT');

    const sayi = await pool.query('SELECT count(*)::int AS n FROM people.persons WHERE tenant_id=$1', [
      tenantId,
    ]);
    expect(sayi.rows[0].n).toBe(2);
  });

  it('benzer kayıt varken gerekçesiz 409 PERSON_SIMILAR, gerekçeyle geçer', async () => {
    const oturum = await giris(YONETICI);
    await kisiEkle(oturum, { firstName: 'Mehmet', lastName: 'Demir', phone: '0532 333 00 01' });

    const res = await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send(govde({ firstName: 'Mehmet', lastName: 'Demir', phone: '0532 333 00 02' }))
      .expect(409);
    expect(res.body.code).toBe('PERSON_SIMILAR');

    const ikinci = await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send(
        govde({
          firstName: 'Mehmet',
          lastName: 'Demir',
          phone: '0532 333 00 02',
          reason: 'Aynı adlı ikinci çalışan',
        }),
      )
      .expect(201);

    const gecmis = await sunucu
      .get(`/api/people/${ikinci.body.id}/history`)
      .set('Cookie', oturum)
      .expect(200);
    expect(gecmis.body[0]).toMatchObject({
      field: 'Kayıt',
      to: 'Eklendi',
      reason: 'Aynı adlı ikinci çalışan',
    });
  });

  it('mergeInto: yeni kayıt açılmaz, hedef güncellenir ve türü korunur', async () => {
    const oturum = await giris(YONETICI);
    const hedefId = await kisiEkle(oturum, {
      firstName: 'Mehmet',
      lastName: 'Demir',
      phone: '0532 333 00 01',
    });

    const res = await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send(
        govde({
          type: 'customer',
          firstName: 'Mehmet',
          lastName: 'Demir',
          phone: '0532 333 00 05',
          externalRef: 'CR900',
          mergeInto: hedefId,
        }),
      )
      .expect(201);

    expect(res.body.id).toBe(hedefId);
    // Birleştirme kimlik değiştirme aracı değil: tür hedefin türünde kalır.
    expect(res.body.type).toBe('employee');
    expect(res.body.phoneMasked).toBe('•••• 0005');
    expect(res.body.externalRef).toBe('CR900');

    const sayi = await pool.query('SELECT count(*)::int AS n FROM people.persons WHERE tenant_id=$1', [
      tenantId,
    ]);
    expect(sayi.rows[0].n).toBe(3);
  });

  it('denetim kaydına person.create yazılır', async () => {
    const oturum = await giris(YONETICI);
    const id = await kisiEkle(oturum);
    const kayit = await denetim('person.create', id);
    expect(kayit).toHaveLength(1);
    expect(kayit[0]!.meta).toMatchObject({ roles: ['employee'], unitId: uretimId });
  });
});

describe('kişi düzenleme', () => {
  it('sürüm damgası uymuyorsa 409 PERSON_VERSION', async () => {
    const oturum = await giris(YONETICI);
    const id = await kisiEkle(oturum);
    const res = await sunucu
      .put(`/api/people/${id}`)
      .set('Cookie', oturum)
      .send(govde({ phone: '', version: '2020-01-01T00:00:00.000Z' }))
      .expect(409);
    expect(res.body.code).toBe('PERSON_VERSION');
  });

  it('kimlik engelleri 409 PERSON_IDENTITY', async () => {
    const oturum = await giris(YONETICI);
    const id = await kisiEkle(oturum, { firstName: 'Zeynep', lastName: 'Kaya' });
    const v = await surum(oturum, id);

    const dene = async (alanlar: Record<string, unknown>) =>
      (
        await sunucu
          .put(`/api/people/${id}`)
          .set('Cookie', oturum)
          .send(govde({ firstName: 'Zeynep', lastName: 'Kaya', phone: '', version: v, ...alanlar }))
          .expect(409)
      ).body.fields.identity;

    expect(await dene({ lastName: 'Demir' })).toBe('reasonRequired');
    expect(await dene({ lastName: 'Demir', phone: '0532 999 00 09', reason: 'Evlilik' })).toBe(
      'blocked',
    );
  });

  it('e-posta izni: ayrıntıda döner, kapatılır; gönderilmezse korunur (çok kanallı 7. adım)', async () => {
    const oturum = await giris(YONETICI);
    const id = await kisiEkle(oturum, { firstName: 'Ece', lastName: 'İzin' });
    const detay = async () => (await sunucu.get(`/api/people/${id}`).set('Cookie', oturum).expect(200)).body;
    expect((await detay()).emailOk).toBe(true);

    const v1 = await surum(oturum, id);
    await sunucu
      .put(`/api/people/${id}`)
      .set('Cookie', oturum)
      .send(govde({ firstName: 'Ece', lastName: 'İzin', phone: '', version: v1, emailOk: false }))
      .expect(200);
    expect((await detay()).emailOk).toBe(false);

    // emailOk gönderilmeyen eski istemci izni değiştirmez
    const v2 = await surum(oturum, id);
    const g = govde({ firstName: 'Ece', lastName: 'İzin', phone: '', version: v2 });
    delete (g as Record<string, unknown>).emailOk;
    await sunucu.put(`/api/people/${id}`).set('Cookie', oturum).send(g).expect(200);
    expect((await detay()).emailOk).toBe(false);
  });

  it('telefon alanı boş bırakılınca mevcut numara korunur', async () => {
    const oturum = await giris(YONETICI);
    const id = await kisiEkle(oturum, { phone: '0532 555 00 01' });

    const res = await sunucu
      .put(`/api/people/${id}`)
      .set('Cookie', oturum)
      .send(govde({ phone: '', email: 'yeni@ozbag.local' }))
      .expect(200);

    expect(res.body.phoneMasked).toBe('•••• 0001');
    expect(res.body.email).toBe('yeni@ozbag.local');
  });

  it('birim değişince geçmişe satır düşer ve atama zinciri kapanıp açılır', async () => {
    const oturum = await giris(YONETICI);
    const id = await kisiEkle(oturum);

    await sunucu
      .put(`/api/people/${id}`)
      .set('Cookie', oturum)
      .send(govde({ phone: '', unitId: satisId }))
      .expect(200);

    expect(await acikAtama(id)).toBe(satisId);
    const gecmis = await sunucu.get(`/api/people/${id}/history`).set('Cookie', oturum).expect(200);
    expect(gecmis.body[0]).toMatchObject({ field: 'Birim', from: 'Üretim', to: 'Satış' });
  });

  it('KİLİTLİ kayıtta yalnız e-posta ve izinler değişir, kimlik alanları durur', async () => {
    const oturum = await giris(YONETICI);
    const once = await ham(kilitliId);

    const res = await sunucu
      .put(`/api/people/${kilitliId}`)
      .set('Cookie', oturum)
      .send(
        govde({
          firstName: 'Ele',
          lastName: 'Geçirildi',
          type: 'customer',
          phone: '0532 666 00 01',
          externalRef: 'HACK',
          unitId: satisId,
          email: 'yeni@ozbag.local',
          smsOk: false,
          whatsappOk: true,
          groupIds: [statikGrupId],
        }),
      )
      .expect(200);

    expect(res.body).toMatchObject({
      firstName: 'Kilitli',
      lastName: 'Kayıt',
      type: 'employee',
      externalRef: 'ENT001',
      unitId: uretimId,
      phoneMasked: '•••• 0011',
      email: 'yeni@ozbag.local',
      smsOk: false,
      whatsappOk: true,
      locked: true,
    });
    expect(res.body.groupIds).toEqual([statikGrupId]);

    const sonra = await ham(kilitliId);
    expect(sonra.first_name).toBe(once.first_name);
    expect(sonra.phone_last4).toBe(once.phone_last4);
    expect(sonra.unit_id).toBe(once.unit_id);
    expect(sonra.external_ref).toBe(once.external_ref);
  });

  it('kapsam dışı kişi düzenlenemez: 404 ve kayıt değişmez', async () => {
    const oturum = await giris(YONETICI);
    await sunucu
      .put(`/api/people/${disKisiId}`)
      .set('Cookie', oturum)
      .send(govde({ firstName: 'Ele', lastName: 'Geçirildi', phone: '' }))
      .expect(404);

    expect((await ham(disKisiId)).first_name).toBe('Kapsam');
  });

  it('grup üyeliği eklenir ve kaldırılır', async () => {
    const oturum = await giris(YONETICI);
    const id = await kisiEkle(oturum, { groupIds: [statikGrupId] });

    const bosalt = await sunucu
      .put(`/api/people/${id}`)
      .set('Cookie', oturum)
      .send(govde({ phone: '', groupIds: [] }))
      .expect(200);
    expect(bosalt.body.groupIds).toEqual([]);

    const geri = await sunucu
      .put(`/api/people/${id}`)
      .set('Cookie', oturum)
      .send(govde({ phone: '', groupIds: [statikGrupId] }))
      .expect(200);
    expect(geri.body.groupIds).toEqual([statikGrupId]);
  });
});

describe('pasife alma ve aktifleştirme', () => {
  it('pasife alınır, listeden düşer, geçmişe Durum satırı yazılır', async () => {
    const oturum = await giris(YONETICI);
    const id = await kisiEkle(oturum);

    await sunucu.post(`/api/people/${id}/deactivate`).set('Cookie', oturum).expect(204);
    // İkinci çağrı hata vermez (ekran iki kez tıklamayı sorun etmesin).
    await sunucu.post(`/api/people/${id}/deactivate`).set('Cookie', oturum).expect(204);

    const liste = await sunucu.get('/api/people').set('Cookie', oturum).expect(200);
    expect(liste.body.items.some((p: { id: string }) => p.id === id)).toBe(false);

    const pasifler = await sunucu.get('/api/people?status=inactive').set('Cookie', oturum).expect(200);
    expect(pasifler.body.items.some((p: { id: string }) => p.id === id)).toBe(true);

    // Birimde artık sayılmaz: açık atama kapanır.
    expect(await acikAtama(id)).toBeNull();

    const gecmis = await sunucu.get(`/api/people/${id}/history`).set('Cookie', oturum).expect(200);
    expect(gecmis.body[0]).toMatchObject({ field: 'Durum', from: 'Aktif', to: 'Pasif' });
  });

  it('KİLİTLİ kayıt pasife alınamaz: 409 PERSON_LOCKED_SOURCE', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .post(`/api/people/${kilitliId}/deactivate`)
      .set('Cookie', oturum)
      .expect(409);
    expect(res.body.code).toBe('PERSON_LOCKED_SOURCE');
    expect((await ham(kilitliId)).status).toBe('active');
  });

  it('aktifleştirilir ve birim ataması yeniden açılır', async () => {
    const oturum = await giris(YONETICI);
    const id = await kisiEkle(oturum);
    await sunucu.post(`/api/people/${id}/deactivate`).set('Cookie', oturum).expect(204);

    await sunucu.post(`/api/people/${id}/reactivate`).set('Cookie', oturum).expect(204);
    expect((await ham(id)).status).toBe('active');
    expect(await acikAtama(id)).toBe(uretimId);

    const gecmis = await sunucu.get(`/api/people/${id}/history`).set('Cookie', oturum).expect(200);
    expect(gecmis.body[0]).toMatchObject({ field: 'Durum', from: 'Pasif', to: 'Aktif' });
  });

  it('numara bu arada başka aktif kişiye geçtiyse 409 PERSON_CONFLICT', async () => {
    const oturum = await giris(YONETICI);
    const id = await kisiEkle(oturum, { phone: '0532 121 00 01' });
    await sunucu.post(`/api/people/${id}/deactivate`).set('Cookie', oturum).expect(204);

    // Aynı numara pasif kayıtta engel değil: başkasına verilebilir.
    await kisiEkle(oturum, { firstName: 'Devralan', phone: '0532 121 00 01' });

    const res = await sunucu.post(`/api/people/${id}/reactivate`).set('Cookie', oturum).expect(409);
    expect(res.body.code).toBe('PERSON_CONFLICT');
    expect((await ham(id)).status).toBe('passive');
  });

  it('birimi pasif olan kişi aktifleştirilemez: 409 PERSON_UNIT_PASSIVE', async () => {
    const oturum = await giris(YONETICI);
    const id = await kisiTohumla({
      unitId: pasifBirimId,
      firstName: 'Kapalı',
      lastName: 'Şubeli',
      phone: '+905556660066',
      passive: true,
    });

    const res = await sunucu.post(`/api/people/${id}/reactivate`).set('Cookie', oturum).expect(409);
    expect(res.body.code).toBe('PERSON_UNIT_PASSIVE');
  });

  it('kapsam dışı kişi pasife alınamaz: 404', async () => {
    const oturum = await giris(YONETICI);
    await sunucu.post(`/api/people/${disKisiId}/deactivate`).set('Cookie', oturum).expect(404);
    expect((await ham(disKisiId)).status).toBe('active');
  });
});

describe('geçmiş', () => {
  it('alan adları Türkçe, telefon MASKELİ, gerekçe ve kişi adı dolu', async () => {
    const oturum = await giris(YONETICI);
    const id = await kisiEkle(oturum, { firstName: 'Elif', lastName: 'Ak', phone: '0532 171 00 01' });

    await sunucu
      .put(`/api/people/${id}`)
      .set('Cookie', oturum)
      .send(
        govde({
          firstName: 'Elif',
          lastName: 'Akın',
          phone: '',
          externalRef: 'SC77',
          reason: 'Evlilik',
        }),
      )
      .expect(200);

    const res = await sunucu.get(`/api/people/${id}/history`).set('Cookie', oturum).expect(200);
    const alanlar = res.body.map((h: { field: string }) => h.field);
    expect(alanlar).toContain('Soyad');
    expect(alanlar).toContain('Sicil / cari kod');

    const soyad = res.body.find((h: { field: string }) => h.field === 'Soyad');
    expect(soyad).toMatchObject({ from: 'Ak', to: 'Akın', reason: 'Evlilik' });
    expect(soyad.by).toBe('E2E Rehber Sorumlusu');

    // Gerekçe yalnız ad değişikliğine yazılır.
    const sicil = res.body.find((h: { field: string }) => h.field === 'Sicil / cari kod');
    expect(sicil.reason).toBeNull();
  });

  it('numara değişikliği geçmişte maskeli durur', async () => {
    const oturum = await giris(YONETICI);
    const id = await kisiEkle(oturum, { phone: '0532 181 00 01' });
    await sunucu
      .put(`/api/people/${id}`)
      .set('Cookie', oturum)
      .send(govde({ phone: '0532 181 00 02' }))
      .expect(200);

    const res = await sunucu.get(`/api/people/${id}/history`).set('Cookie', oturum).expect(200);
    const tel = res.body.find((h: { field: string }) => h.field === 'Telefon');
    expect(tel).toMatchObject({ from: '•••• 0001', to: '•••• 0002' });
    // Açık numara geçmişte GEÇMEZ.
    expect(JSON.stringify(res.body)).not.toContain('5321810001');
  });

  it('kapsam dışı kişinin geçmişi 404', async () => {
    const oturum = await giris(YONETICI);
    await sunucu.get(`/api/people/${disKisiId}/history`).set('Cookie', oturum).expect(404);
  });
});

describe('toplu işlem', () => {
  // Gruba ekleme grup üyeliği yazar: YONETICI'de groups.manage yok, bu yüzden ADMIN oturumu
  it('gruba ekler, zaten üye olanı atlar', async () => {
    const oturum = await giris(ADMIN);
    const a = await kisiEkle(oturum, { firstName: 'Bir', phone: '0532 191 00 01' });
    const b = await kisiEkle(oturum, { firstName: 'İki', phone: '0532 191 00 02' });

    const ilk = await sunucu
      .post('/api/people/bulk')
      .set('Cookie', oturum)
      .send({ action: 'addToGroup', ids: [a, b], value: statikGrupId })
      .expect(200);
    expect(ilk.body).toEqual({ done: 2, skipped: 0 });

    const ikinci = await sunucu
      .post('/api/people/bulk')
      .set('Cookie', oturum)
      .send({ action: 'addToGroup', ids: [a, b], value: statikGrupId })
      .expect(200);
    expect(ikinci.body).toEqual({ done: 0, skipped: 2 });
  });

  it('dinamik grup ve olmayan grup reddedilir, kimseye dokunulmaz', async () => {
    const oturum = await giris(ADMIN);
    const id = await kisiEkle(oturum);

    for (const value of [dinamikGrupId, '999999']) {
      const res = await sunucu
        .post('/api/people/bulk')
        .set('Cookie', oturum)
        .send({ action: 'addToGroup', ids: [id], value })
        .expect(422);
      expect(res.body).toMatchObject({ code: 'VALIDATION', fields: { value: 'invalid' } });
    }

    const uyelik = await pool.query('SELECT 1 FROM people.group_members WHERE person_id = $1', [id]);
    expect(uyelik.rowCount).toBe(0);
  });

  it('gruba eklemek groups.manage ister: people.manage tek başına 403', async () => {
    const oturum = await giris(YONETICI);
    const id = await kisiEkle(oturum, { firstName: 'Grupsuz', phone: '0532 193 00 01' });

    const res = await sunucu
      .post('/api/people/bulk')
      .set('Cookie', oturum)
      .send({ action: 'addToGroup', ids: [id], value: statikGrupId })
      .expect(403);
    expect(res.body).toMatchObject({ code: 'FORBIDDEN', fields: { permission: 'groups.manage' } });

    // Hiçbir üyelik yazılmadı: kontrol hedef doğrulamasından ve transaction'dan önce
    const uyelik = await pool.query('SELECT 1 FROM people.group_members WHERE person_id = $1', [id]);
    expect(uyelik.rowCount).toBe(0);
  });

  it('birim değiştirir; kilitli, aynı birimde ve kapsam dışı olanları atlar', async () => {
    const oturum = await giris(YONETICI);
    const a = await kisiEkle(oturum, { firstName: 'Taşınan', phone: '0532 202 00 01' });
    const b = await kisiEkle(oturum, { firstName: 'Zaten', unitId: satisId, phone: '0532 202 00 02' });

    const res = await sunucu
      .post('/api/people/bulk')
      .set('Cookie', oturum)
      .send({ action: 'changeUnit', ids: [a, b, kilitliId, disKisiId, '4242'], value: satisId })
      .expect(200);

    expect(res.body).toEqual({ done: 1, skipped: 4 });
    expect(await acikAtama(a)).toBe(satisId);
    expect((await ham(kilitliId)).unit_id).toBe(uretimId);
    expect((await ham(disKisiId)).unit_id).toBe(disBirimId);
  });

  it('kapsam dışı/pasif birime toplu taşıma reddedilir', async () => {
    const oturum = await giris(YONETICI);
    const id = await kisiEkle(oturum);
    for (const value of [disBirimId, pasifBirimId]) {
      const res = await sunucu
        .post('/api/people/bulk')
        .set('Cookie', oturum)
        .send({ action: 'changeUnit', ids: [id], value })
        .expect(422);
      expect(res.body.code).toBe('UNIT_OUT_OF_SCOPE');
    }
    expect(await acikAtama(id)).toBe(uretimId);
  });

  it('pasife alır; kilitli ve zaten pasif olanları atlar', async () => {
    const oturum = await giris(YONETICI);
    const a = await kisiEkle(oturum, { firstName: 'Kapanan', phone: '0532 212 00 01' });
    const b = await kisiEkle(oturum, { firstName: 'Önceden', phone: '0532 212 00 02' });
    await sunucu.post(`/api/people/${b}/deactivate`).set('Cookie', oturum).expect(204);

    const res = await sunucu
      .post('/api/people/bulk')
      .set('Cookie', oturum)
      .send({ action: 'deactivate', ids: [a, b, kilitliId] })
      .expect(200);

    expect(res.body).toEqual({ done: 1, skipped: 2 });
    expect((await ham(a)).status).toBe('passive');
    expect((await ham(kilitliId)).status).toBe('active');
  });

  it('boş liste ve 500 üstü seçim reddedilir', async () => {
    const oturum = await giris(YONETICI);
    await sunucu
      .post('/api/people/bulk')
      .set('Cookie', oturum)
      .send({ action: 'deactivate', ids: [] })
      .expect(400);
    await sunucu
      .post('/api/people/bulk')
      .set('Cookie', oturum)
      .send({ action: 'deactivate', ids: Array.from({ length: 501 }, (_, i) => String(i + 1)) })
      .expect(400);
  });

  it('toplu aktifleştirir; zaten aktif olanı atlar', async () => {
    const oturum = await giris(YONETICI);
    const a = await kisiEkle(oturum, { firstName: 'Geri', phone: '0532 213 00 01' });
    const b = await kisiEkle(oturum, { firstName: 'Duran', phone: '0532 213 00 02' });
    await sunucu.post(`/api/people/${a}/deactivate`).set('Cookie', oturum).expect(204);

    const res = await sunucu
      .post('/api/people/bulk')
      .set('Cookie', oturum)
      .send({ action: 'reactivate', ids: [a, b] })
      .expect(200);

    // a açıldı, b zaten aktifti.
    expect(res.body).toEqual({ done: 1, skipped: 1 });
    expect((await ham(a)).status).toBe('active');
    // Birim geçmişi yeniden açılır: kişi bugünden itibaren yine aynı birimde.
    expect(await acikAtama(a)).toBe(uretimId);
  });

  it('toplu aktifleştirmede birimi pasif olan kişi atlanır', async () => {
    const oturum = await giris(YONETICI);
    const id = await kisiEkle(oturum, { firstName: 'Kapalı', phone: '0532 213 00 03' });
    await sunucu.post(`/api/people/${id}/deactivate`).set('Cookie', oturum).expect(204);
    // Kişiyi pasif birime taşı (API birime kişi bağlamayı engeller, doğrudan yazılır).
    await pool.query('UPDATE people.persons SET unit_id = $2 WHERE id = $1', [id, pasifBirimId]);

    const res = await sunucu
      .post('/api/people/bulk')
      .set('Cookie', oturum)
      .send({ action: 'reactivate', ids: [id] })
      .expect(200);

    expect(res.body).toEqual({ done: 0, skipped: 1 });
    expect((await ham(id)).status).toBe('passive');
  });

  it('toplu aktifleştirmede numarası başkasına geçmiş kişi atlanır, diğerleri açılır', async () => {
    const oturum = await giris(YONETICI);
    const eski = await kisiEkle(oturum, { firstName: 'Numarası', phone: '0532 214 00 01' });
    const temiz = await kisiEkle(oturum, { firstName: 'Temiz', phone: '0532 214 00 02' });
    await sunucu.post(`/api/people/${eski}/deactivate`).set('Cookie', oturum).expect(204);
    await sunucu.post(`/api/people/${temiz}/deactivate`).set('Cookie', oturum).expect(204);
    // Numara boşta kaldı; başka birine verildi (tekillik yalnız aktifleri kapsıyor).
    await kisiEkle(oturum, { firstName: 'Yeni', phone: '0532 214 00 01', externalRef: 'DEVRALAN' });

    const res = await sunucu
      .post('/api/people/bulk')
      .set('Cookie', oturum)
      .send({ action: 'reactivate', ids: [eski, temiz] })
      .expect(200);

    // Tek kusurlu kayıt yüzünden işlemin tamamı iptal olmaz.
    expect(res.body).toEqual({ done: 1, skipped: 1 });
    expect((await ham(eski)).status).toBe('passive');
    expect((await ham(temiz)).status).toBe('active');
  });

  it('tek denetim satırı yazılır (op, done, skipped)', async () => {
    const oturum = await giris(YONETICI);
    const id = await kisiEkle(oturum);
    await sunucu
      .post('/api/people/bulk')
      .set('Cookie', oturum)
      .send({ action: 'deactivate', ids: [id] })
      .expect(200);

    const kayit = await denetim('person.bulk');
    expect(kayit[0]!.meta).toMatchObject({ op: 'deactivate', done: '1', skipped: '0' });
    expect(kayit[0]!.subject_id).toBeNull();
  });
});

describe('telefonu açma', () => {
  it('izin yoksa 403 FORBIDDEN ve deneme denetim kaydına REDDEDİLDİ olarak yazılır', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .post(`/api/people/${kilitliId}/reveal-phone`)
      .set('Cookie', oturum)
      .send({ justification: 'Musteri geri arayisi' })
      .expect(403);
    expect(res.body).toMatchObject({ code: 'FORBIDDEN', fields: { permission: 'people.revealPhone' } });

    const kayit = await denetim('phoneRevealed', kilitliId);
    expect(kayit[0]!.meta).toMatchObject({ result: 'denied', reason: 'no_permission' });
  });

  it('izin var ama TOTP kurulu değilse 403 TOTP_REQUIRED (kayıt da düşer)', async () => {
    const oturum = await giris(ACAN);
    const res = await sunucu
      .post(`/api/people/${kilitliId}/reveal-phone`)
      .set('Cookie', oturum)
      .send({ justification: 'Musteri geri arayisi' })
      .expect(403);
    expect(res.body.code).toBe('TOTP_REQUIRED');

    const kayit = await denetim('phoneRevealed', kilitliId);
    expect(kayit[0]!.meta).toMatchObject({ result: 'denied', reason: 'no_totp' });
  });

  it('step-up tazeyse açık numarayı verir ve MASKELİ olarak günlüğe yazar', async () => {
    const { c } = await totpliGiris();
    const res = await sunucu
      .post(`/api/people/${kilitliId}/reveal-phone`)
      .set('Cookie', c)
      .send({ justification: 'Musteri geri arayisi' })
      .expect(200);

    // Sözleşmedeki biçim: "0555 111 00 11"
    expect(res.body.phone).toBe('0555 111 00 11');

    const kayit = await denetim('phoneRevealed', kilitliId);
    // Günlük numaranın ikinci bir kopyası olmaz.
    expect(kayit[0]!.meta).toEqual({ phone: '•••• 0011', justification: 'Musteri geri arayisi' });
  });

  it('step-up süresi dolduysa 403 STEPUP_REQUIRED, kodla tekrar açılır', async () => {
    const { c, secret } = await totpliGiris();
    await stepupEskit(c);

    const res = await sunucu
      .post(`/api/people/${kilitliId}/reveal-phone`)
      .set('Cookie', c)
      .send({ justification: 'Musteri geri arayisi' })
      .expect(403);
    expect(res.body).toMatchObject({ code: 'STEPUP_REQUIRED', fields: { windowSeconds: '300' } });

    // Aynı kod ikinci kez geçmeyeceği için zaman adımı sıfırlanıyor (testte beklemek yerine).
    await pool.query('UPDATE iam.user_totp SET last_step = NULL WHERE user_id = $1', [acanId]);
    await sunucu
      .post('/api/auth/totp/stepup')
      .set('Cookie', c)
      .send({ code: generateSync({ secret }), reason: 'Müşteri geri arama' })
      .expect(204);

    await sunucu
      .post(`/api/people/${kilitliId}/reveal-phone`)
      .set('Cookie', c)
      .send({ justification: 'Musteri geri arayisi' })
      .expect(200);
  });

  it('kapsam dışı kişinin numarası açılmaz: 404', async () => {
    const { c } = await totpliGiris();
    await sunucu
      .post(`/api/people/${disKisiId}/reveal-phone`)
      .set('Cookie', c)
      .send({ justification: 'Musteri geri arayisi' })
      .expect(404);
  });

  /**
   * Gerekçe zorunlu (6.2 kararı): kod penceresi 5 dakika açık kalsa da her açma kendi
   * sebebini taşır. Sunucu alan bazlı 422 veriyor, sahte API de aynı biçimi döndürüyor.
   */
  it('gerekçesiz açma 422 VALIDATION ve numara açılmaz', async () => {
    const { c } = await totpliGiris();
    const oncesi = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM audit.log
        WHERE tenant_id = $1 AND action = 'phoneRevealed' AND subject_id = $2`,
      [tenantId, kilitliId],
    );
    const once = oncesi.rows[0]!.n;

    const bos = await sunucu
      .post(`/api/people/${kilitliId}/reveal-phone`)
      .set('Cookie', c)
      .send({})
      .expect(422);
    expect(bos.body).toMatchObject({ code: 'VALIDATION', fields: { justification: 'required' } });

    // Yalnız boşluk da gerekçe sayılmaz.
    await sunucu
      .post(`/api/people/${kilitliId}/reveal-phone`)
      .set('Cookie', c)
      .send({ justification: '   ' })
      .expect(422);

    // Numara açılmadığı için günlüğe de yazılmaz: satır sayısı değişmez.
    // (audit.log silinemez, o yüzden "önce/sonra sayı" karşılaştırılıyor.)
    const sonra = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM audit.log
        WHERE tenant_id = $1 AND action = 'phoneRevealed' AND subject_id = $2`,
      [tenantId, kilitliId],
    );
    expect(sonra.rows[0]!.n).toBe(once);
  });

  it('gerekçe denetim kaydına yazılır ve her açmada ayrı tutulur', async () => {
    const { c } = await totpliGiris();

    for (const gerekce of ['Müşteri geri arayışı', 'İK dosya kontrolü']) {
      await sunucu
        .post(`/api/people/${kilitliId}/reveal-phone`)
        .set('Cookie', c)
        .send({ justification: gerekce })
        .expect(200);
    }

    // denetim() en yeniyi başa koyuyor; son iki satır bu iki açmaya ait.
    const kayit = await denetim('phoneRevealed', kilitliId);
    expect(
      kayit.slice(0, 2).map((k) => (k.meta as { justification: string }).justification),
    ).toEqual(['İK dosya kontrolü', 'Müşteri geri arayışı']);
  });

  it('numarası olmayan kişi 404 (günlüğe yazılmaz)', async () => {
    const { c } = await totpliGiris();
    const id = await kisiTohumla({
      unitId: uretimId,
      firstName: 'Numarasız',
      lastName: 'Kişi',
      phone: null,
    });
    await sunucu
      .post(`/api/people/${id}/reveal-phone`)
      .set('Cookie', c)
      .send({ justification: 'Musteri geri arayisi' })
      .expect(404);

    const kayit = await denetim('phoneRevealed', id);
    expect(kayit).toHaveLength(0);
  });
});

describe('kanal engelleri', () => {
  it('kartta numara / adres engelleri görünür; kaldırılınca denetime yazılır', async () => {
    await pool.query('DELETE FROM dist.suppressions WHERE tenant_id = $1', [tenantId]);
    const c = await giris(ADMIN);
    const id = await kisiEkle(c, { phone: '0532 000 00 41', email: 'engel@ornek.com' });
    await pool.query(
      `INSERT INTO dist.suppressions (tenant_id, channel, to_bidx, reason, expires_at)
       SELECT tenant_id, 'whatsapp'::dist.channel, phone_bidx, 'not_on_whatsapp', now() + interval '10 days'
         FROM people.persons WHERE id = $1
       UNION ALL
       SELECT tenant_id, 'email'::dist.channel, email_bidx, 'invalid_email', NULL FROM people.persons WHERE id = $1`,
      [id],
    );

    const kart = await sunucu.get(`/api/people/${id}`).set('Cookie', c).expect(200);
    expect(kart.body.blocks).toHaveLength(2);
    expect(kart.body.blocks[0]).toMatchObject({ channel: 'whatsapp', reason: 'not_on_whatsapp' });
    expect(kart.body.blocks[0].until).not.toBeNull();
    expect(kart.body.blocks[1]).toMatchObject({ channel: 'email', reason: 'invalid_email', until: null });

    await sunucu
      .post(`/api/people/${id}/unblock`)
      .set('Cookie', c)
      .send({ channel: 'fax' })
      .expect(400);
    await sunucu
      .post(`/api/people/${id}/unblock`)
      .set('Cookie', c)
      .send({ channel: 'whatsapp' })
      .expect(204);

    const sonra = await sunucu.get(`/api/people/${id}`).set('Cookie', c).expect(200);
    expect(sonra.body.blocks.map((b: { channel: string }) => b.channel)).toEqual(['email']);
    const kayit = await denetim('person.unblock', id);
    expect(kayit[0]?.meta).toMatchObject({ channel: 'whatsapp', block: 'not_on_whatsapp' });
  });

  it('kapsam dışı kişinin engeli kaldırılamaz (404)', async () => {
    const c = await giris(YONETICI);
    await sunucu
      .post(`/api/people/${disKisiId}/unblock`)
      .set('Cookie', c)
      .send({ channel: 'sms' })
      .expect(404);
  });
});
