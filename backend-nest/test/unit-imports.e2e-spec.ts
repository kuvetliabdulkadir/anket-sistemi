// Birim aktarma uçlarının uçtan uca testleri: gerçek Nest uygulaması, gerçek PostgreSQL,
// gerçek HTTP istekleri. Sözleşme: frontend/packages/api/src/unitImports.ts
//
// Çalıştırma: npm run test:e2e   (DATABASE_URL ve APP_ENCRYPTION_KEY .env'den gelir)
//
// Kendi kiracısını ('e2e-unit-imports') kurar. Her testten önce aktarımla eklenen
// birimler ve partiler silinip sabit ağaç yeniden kurulur. Kullanıcılar ve denetim
// kayıtları SİLİNMEZ: audit.log değiştirilemez bir tablodur.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { ApiExceptionFilter } from '../src/common/api-exception.filter.js';
import { LoginRateLimitGuard } from '../src/common/rate-limit.guard.js';
import { hashPassword } from '../src/modules/auth/password.js';

/** units.manage + units.import: kapsamı kök birimin alt ağacı. */
const AKTARAN = 'e2e-uimports-manager@ozbag.local';
/** Yalnız units.manage: birim aktarma ucuna giremez. */
const OKUR = 'e2e-uimports-reader@ozbag.local';
const PAROLA = 'E2eParola123';

// Kök yolu dış birimden ALFABETİK ÖNCE olmalı: plan, üstü boş satırları kiracının
// path sırasına göre ilk kök birime bağlıyor.
const KOK_PATH = 'e2e_uimp_kok';
const DIS_PATH = 'e2e_uimp_zdis';
const TUR_ADI = 'E2E Departman';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;

let tenantId: string;
let turId: string;
let aktaranId: string;
let okurId: string;
let aktaranRolId: string;
let okurRolId: string;
let kokId: string;
let uretimId: string;
let kaliteId: string; // kodsuz: üst + ad ile eşleşir
let satisId: string; // içinde aktif kişi var: pasife alınamaz
let bosSubeId: string; // boş: pasife alınabilir
let disBirimId: string; // kapsam dışı

function cerez(res: request.Response): string {
  const basliklar = res.headers['set-cookie'];
  const dizi = Array.isArray(basliklar) ? basliklar : basliklar ? [basliklar] : [];
  const satir = dizi.find((c) => c.startsWith('anket_session='));
  if (!satir) throw new Error('Oturum çerezi yanıtta yok');
  return satir.split(';')[0]!;
}

async function giris(email: string): Promise<string> {
  const res = await sunucu.post('/api/auth/login').send({ email, password: PAROLA }).expect(200);
  return cerez(res);
}

/** Sözleşmedeki UnitImportRow; testler yalnız değişen alanı verir. */
function satir(ustu: Record<string, unknown> = {}) {
  return {
    rowNo: 2,
    name: 'Yeni Birim',
    code: '',
    parentRef: 'E2EUKOK',
    typeRaw: TUR_ADI,
    address: '',
    city: '',
    contact: '',
    warnings: [],
    ...ustu,
  };
}

interface Onizleme {
  id: string;
  counts: Record<string, number>;
  rows: { rowNo: number; status: string; name: string; errors: { message: string }[]; warnings: string[] }[];
  previousUpload: string | null;
}

async function onizleme(
  oturum: string,
  satirlar: Record<string, unknown>[],
  hash = `h-${Math.random()}`,
): Promise<Onizleme> {
  const res = await sunucu
    .post('/api/imports/units/preview')
    .set('Cookie', oturum)
    .send({ fileName: 'birimler.xlsx', hash, rows: satirlar })
    .expect(200);
  return res.body;
}

async function uygula(
  oturum: string,
  previewId: string,
  deactivateMissing = false,
  key = `ukey-${Math.random()}`,
) {
  const res = await sunucu
    .post(`/api/imports/units/${previewId}/commit`)
    .set('Cookie', oturum)
    .set('Idempotency-Key', key)
    .send({ deactivateMissing })
    .expect(200);
  return res.body;
}

async function birimAra(ad: string) {
  const r = await pool.query<{
    id: string;
    name: string;
    code: string | null;
    parent_id: string | null;
    depth: number;
    status: string;
    city: string | null;
    source: string;
  }>(
    `SELECT id::text AS id, name, code, parent_id::text AS parent_id, depth, status::text AS status,
            city, source::text AS source
       FROM org.units WHERE tenant_id = $1 AND name = $2 ORDER BY path LIMIT 1`,
    [tenantId, ad],
  );
  return r.rows[0] ?? null;
}

async function parti(id: string) {
  const r = await pool.query(
    `SELECT entity::text AS entity, state, file_name, added_ct, updated_ct, skipped_ct,
            deactivated_ct, error_ct
       FROM people.import_batches WHERE id = $1`,
    [id],
  );
  return r.rows[0]!;
}

async function birimSayisi() {
  const r = await pool.query<{ n: string }>(
    'SELECT count(*)::text AS n FROM org.units WHERE tenant_id = $1',
    [tenantId],
  );
  return Number(r.rows[0]!.n);
}

beforeAll(async () => {
  const modul = await Test.createTestingModule({ imports: [AppModule] }).compile();

  app = modul.createNestApplication<NestExpressApplication>({ logger: ['error'] });
  app.use(cookieParser());
  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  app.useGlobalFilters(new ApiExceptionFilter());
  await app.init();

  sunucu = request(app.getHttpServer());
  hizSiniri = modul.get(LoginRateLimitGuard, { strict: false });
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await veriKur();
  await agacKur(); // rol ataması kök birimin kimliğini istiyor: ağaç önce kurulur
  await atamalarKur();
});

afterAll(async () => {
  await pool?.end();
  await app?.close();
});

beforeEach(async () => {
  hizSiniri.sifirla();
  await temizle();
  await sabitAgaciGeriYukle();
});

/**
 * Aktarımın eklediği birimler, partiler ve kişiler silinir. SABİT birimler silinmez:
 * rol ataması onların kimliğine bağlı (şema unit_id boş bırakmaya izin vermiyor).
 */
async function temizle(): Promise<void> {
  const b = `(SELECT id FROM people.import_batches WHERE tenant_id = ${Number(tenantId)})`;
  const k = `(SELECT id FROM people.persons WHERE tenant_id = ${Number(tenantId)})`;
  await pool.query(`DELETE FROM people.import_rows WHERE batch_id IN ${b}`);
  await pool.query('DELETE FROM people.import_batches WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM sys.idempotency_keys WHERE tenant_id = $1', [tenantId]);
  await pool.query(`DELETE FROM people.unit_assignments WHERE person_id IN ${k}`);
  await pool.query('DELETE FROM people.persons WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM org.units WHERE tenant_id = $1 AND NOT (id = ANY($2::bigint[]))', [
    tenantId,
    sabitler(),
  ]);
}

const sabitler = () => [kokId, uretimId, kaliteId, satisId, bosSubeId, disBirimId];

/**
 * Sabit ağaç: kök > (Üretim > Kalite, Satış, Boş Şube) + kapsam dışı ayrı kök.
 * Önceki koşudan kalan ağaç silinir; rol atamaları birimlere bağlı olduğu için önce
 * onlar kaldırılır, atamalarKur sonra yeniden kurar.
 */
async function agacKur(): Promise<void> {
  await pool.query('DELETE FROM iam.role_assignments WHERE user_id = ANY($1::bigint[])', [
    [aktaranId, okurId],
  ]);
  const b = `(SELECT id FROM people.import_batches WHERE tenant_id = ${Number(tenantId)})`;
  const k = `(SELECT id FROM people.persons WHERE tenant_id = ${Number(tenantId)})`;
  await pool.query(`DELETE FROM people.import_rows WHERE batch_id IN ${b}`);
  await pool.query('DELETE FROM people.import_batches WHERE tenant_id = $1', [tenantId]);
  await pool.query(`DELETE FROM people.unit_assignments WHERE person_id IN ${k}`);
  await pool.query('DELETE FROM people.persons WHERE tenant_id = $1', [tenantId]);
  await pool.query('DELETE FROM org.units WHERE tenant_id = $1', [tenantId]);

  const ekle = async (ad: string, kod: string | null, yol: string, ustId: string | null) =>
    (
      await pool.query<{ id: string }>(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,$2,$3,$4,$5::ltree,$6,$7) RETURNING id::text AS id`,
        [tenantId, turId, ad, kod, yol, yol.split('.').length - 1, ustId],
      )
    ).rows[0]!.id;

  kokId = await ekle('E2E Kök', 'E2EUKOK', KOK_PATH, null);
  uretimId = await ekle('Üretim', 'E2EUURT', `${KOK_PATH}.uretim`, kokId);
  kaliteId = await ekle('Kalite', null, `${KOK_PATH}.uretim.kalite`, uretimId);
  satisId = await ekle('Satış', 'E2EUSAT', `${KOK_PATH}.satis`, kokId);
  bosSubeId = await ekle('Boş Şube', 'E2EUBOS', `${KOK_PATH}.bos`, kokId);
  disBirimId = await ekle('E2E Dış Kök', 'E2EUDIS', DIS_PATH, null);

}

/** Testler ağacı değiştiriyor (ad, üst, durum): sabit birimler ilk hâline döner. */
async function sabitAgaciGeriYukle(): Promise<void> {
  const geri = async (
    id: string,
    ad: string,
    kod: string | null,
    yol: string,
    ustId: string | null,
  ) => {
    await pool.query(
      `UPDATE org.units
          SET name = $2, code = $3, path = $4::ltree, depth = $5, parent_id = $6, type_id = $7,
              status = 'active', deactivated_at = NULL, source = 'manual',
              address = NULL, city = NULL, contact = NULL
        WHERE id = $1`,
      [id, ad, kod, yol, yol.split('.').length - 1, ustId, turId],
    );
  };

  await geri(kokId, 'E2E Kök', 'E2EUKOK', KOK_PATH, null);
  await geri(uretimId, 'Üretim', 'E2EUURT', `${KOK_PATH}.uretim`, kokId);
  await geri(kaliteId, 'Kalite', null, `${KOK_PATH}.uretim.kalite`, uretimId);
  await geri(satisId, 'Satış', 'E2EUSAT', `${KOK_PATH}.satis`, kokId);
  await geri(bosSubeId, 'Boş Şube', 'E2EUBOS', `${KOK_PATH}.bos`, kokId);
  await geri(disBirimId, 'E2E Dış Kök', 'E2EUDIS', DIS_PATH, null);

  // Satış'ta aktif bir kişi: o birim pasife ALINAMAZ.
  const kisi = (
    await pool.query<{ id: string }>(
      `INSERT INTO people.persons (tenant_id, type, first_name, last_name, unit_id)
       VALUES ($1,'employee','E2E','Satışçı',$2) RETURNING id::text AS id`,
      [tenantId, satisId],
    )
  ).rows[0]!.id;
  await pool.query(
    'INSERT INTO people.unit_assignments (person_id, unit_id, valid_from) VALUES ($1,$2,now())',
    [kisi, satisId],
  );
}

/** Test kiracısı, izinler, birim türü, iki kullanıcı ve rol atamaları. */
async function veriKur(): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');

    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Birim Aktarma','e2e-unit-imports')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      )
    ).rows[0].id;

    const { PERMISSION_CATALOG } = await import('../src/common/permissions.js');
    for (const izin of PERMISSION_CATALOG) {
      await c.query(
        `INSERT INTO iam.permissions (name, module, is_sensitive) VALUES ($1,$2,$3)
         ON CONFLICT (name) DO UPDATE SET module = EXCLUDED.module, is_sensitive = EXCLUDED.is_sensitive`,
        [izin.code, izin.group, izin.sensitive],
      );
    }

    turId = (
      await c.query(
        `INSERT INTO org.unit_types (tenant_id, code, name, icon)
         VALUES ($1,'e2e-u-dept',$2,'folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, TUR_ADI],
      )
    ).rows[0].id;

    const kullaniciKur = async (email: string, ad: string, superAdmin: boolean) => {
      const v = await c.query(
        'SELECT id FROM iam.users WHERE tenant_id=$1 AND lower(email)=lower($2)',
        [tenantId, email],
      );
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

    aktaranId = await kullaniciKur(AKTARAN, 'E2E Birim Aktarımcısı', false);
    okurId = await kullaniciKur(OKUR, 'E2E Birim Okuru', false);

    const rolKur = async (ad: string, izinler: string[]) => {
      const rol = (
        await c.query(
          `INSERT INTO iam.roles (tenant_id, name) VALUES ($1,$2)
           ON CONFLICT (tenant_id, name) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
          [tenantId, ad],
        )
      ).rows[0].id as string;
      await c.query('DELETE FROM iam.role_permissions WHERE role_id=$1', [rol]);
      await c.query(
        `INSERT INTO iam.role_permissions (role_id, permission_id)
         SELECT $1, id FROM iam.permissions WHERE name = ANY($2::text[])`,
        [rol, izinler],
      );
      return rol;
    };

    // people.import de verilir: "birim partisi kişi ucundan okunamaz" testi izinden değil,
    // entity denetiminden 404 almalı.
    aktaranRolId = await rolKur('E2E Birim Aktarma Yetkisi', [
      'units.manage',
      'units.import',
      'people.import',
    ]);
    okurRolId = await rolKur('E2E Birim Okuma', ['units.manage']);

    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

/** Kapsam: kök birimin alt ağacı; dış kök dışarıda kalır. */
async function atamalarKur(): Promise<void> {
  const ata = async (userId: string, rolId: string) => {
    await pool.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [userId]);
    await pool.query(
      `INSERT INTO iam.role_assignments
         (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
       VALUES ($1,$2,$3,$4::ltree,true,$5)`,
      [userId, rolId, kokId, KOK_PATH, userId],
    );
    await pool.query('DELETE FROM iam.special_grants WHERE user_id=$1', [userId]);
  };

  await ata(aktaranId, aktaranRolId);
  await ata(okurId, okurRolId);
}

describe('izinler', () => {
  it('oturumsuz 401 UNAUTHENTICATED', async () => {
    const res = await sunucu.get('/api/imports/units').expect(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
  });

  it('units.import izni olmayan kullanıcı giremez: 403 FORBIDDEN', async () => {
    const oturum = await giris(OKUR);
    const res = await sunucu
      .post('/api/imports/units/preview')
      .set('Cookie', oturum)
      .send({ fileName: 'a.xlsx', hash: 'h1', rows: [] })
      .expect(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });
});

describe('önizleme', () => {
  it('ağaca dokunmaz; parti entity=units ve ready kalır', async () => {
    const oturum = await giris(AKTARAN);
    const once = await birimSayisi();

    const p = await onizleme(oturum, [satir({ name: 'Lojistik', code: 'LOJ' })]);

    expect(await birimSayisi()).toBe(once);
    const b = await parti(p.id);
    expect(b.entity).toBe('units');
    expect(b.state).toBe('ready');
  });

  it('kod ile eşleşen ve değişmeyen satır unchanged olur', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [satir({ name: 'Üretim', code: 'E2EUURT' })]);

    expect(p.rows[0]!.status).toBe('unchanged');
    expect(p.counts.unchanged).toBe(1);
  });

  it('kodsuz birim üst + ad ile eşleşir, alan değişirse update olur', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [
      satir({ name: 'Kalite', parentRef: 'Üretim', city: 'Bursa' }),
    ]);

    expect(p.rows[0]!.status).toBe('update');
  });

  it('bilinmeyen üst birim, boş ad ve dosya içi tekrar ayrı ayrı yakalanır', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [
      satir({ rowNo: 2, name: 'Köksüz', parentRef: 'YOK' }),
      satir({ rowNo: 3, name: '' }),
      satir({ rowNo: 4, name: 'Tekrar', code: 'TKR' }),
      satir({ rowNo: 5, name: 'Tekrar', code: 'TKR' }),
    ]);

    expect(p.rows[0]!.status).toBe('error');
    expect(p.rows[1]!.status).toBe('error');
    expect(p.rows[2]!.status).toBe('duplicate');
    expect(p.rows[3]!.status).toBe('duplicate');
    expect(p.counts.error).toBe(2);
    expect(p.counts.duplicate).toBe(2);
  });

  it('kapsam dışındaki birime dokunan satır hata verir', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [satir({ name: 'E2E Dış Kök', code: 'E2EUDIS' })]);

    expect(p.rows[0]!.status).toBe('error');
    expect(p.rows[0]!.errors[0]!.message).toContain('kapsam');
  });

  it('aynı dosya ikinci kez yüklenince previousUpload dolu gelir', async () => {
    const oturum = await giris(AKTARAN);
    const hash = `h-${Math.random()}`;
    const ilk = await onizleme(oturum, [satir()], hash);
    const ikinci = await onizleme(oturum, [satir()], hash);

    expect(ilk.previousUpload).toBeNull();
    expect(ikinci.previousUpload).not.toBeNull();
  });
});

describe('dosyada olmayan birimler', () => {
  it('boş birim kapatılabilir, içinde kişi olan blocked gelir ve yol ad zinciridir', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [satir({ name: 'Üretim', code: 'E2EUURT' })]);

    const res = await sunucu
      .get(`/api/imports/units/${p.id}/missing`)
      .set('Cookie', oturum)
      .expect(200);

    const bos = res.body.units.find((u: { name: string }) => u.name === 'Boş Şube');
    const satis = res.body.units.find((u: { name: string }) => u.name === 'Satış');
    expect(bos.blocked).toBe(false);
    expect(satis.blocked).toBe(true);
    expect(satis.activePeople).toBe(1);
    expect(bos.path).toBe('E2E Kök > Boş Şube');
    // Kapsam dışı birim listeye hiç girmez.
    expect(res.body.units.some((u: { name: string }) => u.name === 'E2E Dış Kök')).toBe(false);
  });
});

describe('uygulama', () => {
  it('pasif birim dosyada geçiyorsa yeniden açılır', async () => {
    const oturum = await giris(AKTARAN);
    await pool.query(
      `UPDATE org.units SET status='passive', deactivated_at=now() WHERE id=$1`,
      [bosSubeId],
    );

    const p = await onizleme(oturum, [satir({ name: 'Boş Şube', code: 'E2EUBOS' })]);
    await uygula(oturum, p.id);

    // Kurum onu dosyaya yazdıysa kullanıyor demektir: kapalı birim geri açılır
    const b = await birimAra('Boş Şube');
    expect(b!.status).toBe('active');
  });

  it('dosyada olmayanları kapatırken kök birime dokunmaz', async () => {
    const oturum = await giris(AKTARAN);
    // Dosyada yalnız bir alt birim var; kök de "dosyada yok" adayı olur ama kapatılamaz
    const p = await onizleme(oturum, [satir({ name: 'Boş Şube', code: 'E2EUBOS' })]);

    // Kök aday listesine hiç girmez (missingUnits depth > 0 süzüyor); uygulama
    // adımındaki "kök kapatılamaz" denetimi ikinci savunma hattıdır.
    // Liste uygulamadan ÖNCE okunur: uygulanmış parti için bu uç çalışmaz.
    const eksikler = await sunucu
      .get(`/api/imports/units/${p.id}/missing`)
      .set('Cookie', oturum)
      .expect(200);
    expect(eksikler.body.units.some((u: { id: string }) => u.id === kokId)).toBe(false);

    const sonuc = await uygula(oturum, p.id, true);
    expect(sonuc.deactivated).toBeGreaterThan(0);

    const kok = await pool.query<{ status: string }>(
      'SELECT status::text AS status FROM org.units WHERE id = $1',
      [kokId],
    );
    expect(kok.rows[0]!.status).toBe('active');
  });

  it('ağacı tek dosyadan kurar: üstü dosyadaki satır olan birim de yazılır', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [
      satir({ rowNo: 2, name: 'Bölge A', code: 'blg-a' }),
      satir({ rowNo: 3, name: 'Tesis 1', code: 'TSS', parentRef: 'blg-a' }),
    ]);
    const sonuc = await uygula(oturum, p.id);

    expect(sonuc.created).toBe(2);
    const bolge = await birimAra('Bölge A');
    const tesis = await birimAra('Tesis 1');
    expect(bolge!.parent_id).toBe(kokId);
    expect(tesis!.parent_id).toBe(bolge!.id);
    expect(tesis!.depth).toBe(2);
    expect(bolge!.source).toBe('excel');
    // Kod dosyadaki yazılışıyla durur (normRef büyük harfe çevirirdi).
    expect(bolge!.code).toBe('blg-a');

    const b = await parti(p.id);
    expect(b.state).toBe('applied');
    expect(b.added_ct).toBe(2);
  });

  it('kodu olan birimin üstü değişince taşınır, sayaçta moved görünür', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [
      satir({ name: 'Üretim', code: 'E2EUURT', parentRef: 'E2EUSAT' }),
    ]);
    const sonuc = await uygula(oturum, p.id);

    expect(sonuc.moved).toBe(1);
    expect((await birimAra('Üretim'))!.parent_id).toBe(satisId);
    // Alt ağaç birlikte taşınır.
    expect((await birimAra('Kalite'))!.depth).toBe(3);
  });

  it('kodsuz birim başka bir üstün altında yazılırsa YENİ birimdir (eşleşme üst + ada bakar)', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [satir({ name: 'Kalite', parentRef: 'E2EUSAT' })]);
    const sonuc = await uygula(oturum, p.id);

    expect(sonuc.created).toBe(1);
    expect(sonuc.moved).toBe(0);
    // Eski Kalite yerinde durur; dosyadaki satır Satış'ın altına yeni birim olarak yazılır.
    const r = await pool.query<{ n: string }>(
      "SELECT count(*)::text AS n FROM org.units WHERE tenant_id = $1 AND name = 'Kalite'",
      [tenantId],
    );
    expect(Number(r.rows[0]!.n)).toBe(2);
  });

  it('dosyada olmayanları pasife alır; içi dolu birimi atlar ve sebebini yazar', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [
      satir({ rowNo: 2, name: 'Üretim', code: 'E2EUURT' }),
      satir({ rowNo: 3, name: 'Kalite', parentRef: 'Üretim' }),
    ]);
    const sonuc = await uygula(oturum, p.id, true);

    expect((await birimAra('Boş Şube'))!.status).toBe('passive');
    expect((await birimAra('Satış'))!.status).toBe('active');
    expect(sonuc.deactivated).toBe(1);
    expect(sonuc.skippedRows.some((x: { reason: string }) => x.reason.includes('Satış'))).toBe(true);
  });

  it('hatalı satır yazılmaz, atlanır', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [satir({ name: 'Köksüz', parentRef: 'YOK' })]);
    const sonuc = await uygula(oturum, p.id);

    expect(sonuc.created).toBe(0);
    expect(sonuc.skipped).toBe(1);
    expect(await birimAra('Köksüz')).toBeNull();
  });

  it('Idempotency-Key yoksa 400, aynı key ile ikinci istek işi tekrarlamaz', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [satir({ name: 'Lojistik', code: 'LOJ' })]);

    const eksik = await sunucu
      .post(`/api/imports/units/${p.id}/commit`)
      .set('Cookie', oturum)
      .send({ deactivateMissing: false })
      .expect(400);
    expect(eksik.body.code).toBe('IDEMPOTENCY_KEY_REQUIRED');

    const key = `ukey-${Math.random()}`;
    const ilk = await uygula(oturum, p.id, false, key);
    const ikinci = await uygula(oturum, p.id, false, key);

    expect(ilk.created).toBe(1);
    expect(ikinci.created).toBe(1); // kayıtlı sonuç döndü
    expect(await birimSayisi()).toBe(7); // 6 sabit + 1 yeni
  });

  it('uygulanmış parti ikinci kez uygulanamaz: 409 IMPORT_ALREADY_APPLIED', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [satir({ name: 'Lojistik', code: 'LOJ' })]);
    await uygula(oturum, p.id);

    const res = await sunucu
      .post(`/api/imports/units/${p.id}/commit`)
      .set('Cookie', oturum)
      .set('Idempotency-Key', `ukey-${Math.random()}`)
      .send({ deactivateMissing: false })
      .expect(409);
    expect(res.body.code).toBe('IMPORT_ALREADY_APPLIED');
  });
});

describe('geçmiş ve rapor', () => {
  it('geçmişte yalnız birim partileri görünür ve rapor satır sonuçlarını verir', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [
      satir({ rowNo: 2, name: 'Lojistik', code: 'LOJ' }),
      satir({ rowNo: 3, name: 'Köksüz', parentRef: 'YOK' }),
    ]);
    await uygula(oturum, p.id);

    const gecmis = await sunucu.get('/api/imports/units').set('Cookie', oturum).expect(200);
    expect(gecmis.body).toHaveLength(1);
    expect(gecmis.body[0].fileName).toBe('birimler.xlsx');
    expect(gecmis.body[0].status).toBe('partial'); // bir satır atlandı

    const rapor = await sunucu
      .get(`/api/imports/units/${p.id}/report`)
      .set('Cookie', oturum)
      .expect(200);
    expect(rapor.body.rows).toEqual([
      { rowNo: 2, result: 'Eklendi' },
      { rowNo: 3, result: 'Atlandı' },
    ]);
  });

  it('birim partisi kişi uçlarından okunamaz: 404 IMPORT_NOT_FOUND', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [satir({ name: 'Lojistik', code: 'LOJ' })]);

    // Kişi raporu ucu aynı kimliği tanımamalı; satırların biçimi bambaşka.
    const res = await sunucu.get(`/api/imports/${p.id}/report`).set('Cookie', oturum).expect(404);
    expect(res.body.code).toBe('IMPORT_NOT_FOUND');
  });
});
