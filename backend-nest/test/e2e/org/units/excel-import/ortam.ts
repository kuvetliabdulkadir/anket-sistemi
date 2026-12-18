// Birim aktarma e2e dosyalarının ortak kurulumu: uygulama, havuz, kiracı, kullanıcılar ve sabit ağaç.
// Sözleşme: frontend/packages/api/src/unitImports.ts
// Her dosya en üstte ortamiKur('<anahtar>') çağırır; anahtar kiracı/e-posta/yol adlarına girer,
// böylece paralel koşan dosyalar birbirinin verisine değmez. Her testten önce aktarımla eklenen
// birimler ve partiler silinip sabit ağaç yeniden kurulur. Kullanıcılar ve denetim
// kayıtları SİLİNMEZ: audit.log değiştirilemez bir tablodur.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { LoginRateLimitGuard } from '../../../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../../../src/modules/auth/lib/password.js';
import { cerez, kullaniciYaz, rolYaz } from '../../../../helpers/e2e.js';
import { E2eUygulama } from '../../../../helpers/e2e-app.js';

const PAROLA = 'E2eParola123';
/** units.manage + units.import: kapsamı kök birimin alt ağacı. */
export let AKTARAN = '';
/** Yalnız units.manage: birim aktarma ucuna giremez. */
export let OKUR = '';

// Kök yolu dış birimden ALFABETİK ÖNCE olmalı: plan, üstü boş satırları kiracının
// path sırasına göre ilk kök birime bağlıyor.
let KOK_PATH = '';
let DIS_PATH = '';
let anahtar = '';
export const TUR_ADI = 'E2E Departman';

export let app: NestExpressApplication;
export let pool: Pool;
export let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;

export let tenantId: string;
export let turId: string;
export let aktaranId: string;
export let okurId: string;
export let aktaranRolId: string;
export let okurRolId: string;
export let kokId: string;
export let uretimId: string;
export let kaliteId: string; // kodsuz: üst + ad ile eşleşir
export let satisId: string; // içinde aktif kişi var: pasife alınamaz
export let bosSubeId: string; // boş: pasife alınabilir
export let disBirimId: string; // kapsam dışı

export async function giris(email: string): Promise<string> {
  const res = await sunucu
    .post('/api/auth/login')
    .send({ email, password: PAROLA })
    .expect(200);
  return cerez(res);
}

/** Sözleşmedeki UnitImportRow; testler yalnız değişen alanı verir. */
export function satir(ustu: Record<string, unknown> = {}) {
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

export interface Onizleme {
  id: string;
  counts: Record<string, number>;
  rows: {
    rowNo: number;
    status: string;
    name: string;
    errors: { message: string }[];
    warnings: string[];
  }[];
  previousUpload: string | null;
}

export async function onizleme(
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

export async function uygula(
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

export async function birimAra(ad: string) {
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

export async function parti(id: string) {
  const r = await pool.query(
    `SELECT entity::text AS entity, state, file_name, added_ct, updated_ct, skipped_ct,
            deactivated_ct, error_ct
       FROM people.import_batches WHERE id = $1`,
    [id],
  );
  return r.rows[0]!;
}

export async function birimSayisi() {
  const r = await pool.query<{ n: string }>(
    'SELECT count(*)::text AS n FROM org.units WHERE tenant_id = $1',
    [tenantId],
  );
  return Number(r.rows[0]!.n);
}

/** Kancaları kaydeder; anahtar kiracıya, e-postalara ve ltree yoluna girer. */
export function ortamiKur(ad: string): void {
  anahtar = ad;
  const etiket = ad.replace(/-/g, '_');
  AKTARAN = `e2e-uimports-${ad}-manager@ozbag.local`;
  OKUR = `e2e-uimports-${ad}-reader@ozbag.local`;
  KOK_PATH = `e2e_uimp_${etiket}_kok`;
  DIS_PATH = `e2e_uimp_${etiket}_zdis`;

  beforeAll(async () => {
    const e2e = await E2eUygulama.baslat({ logger: ['error'], pool: false });
    const modul = e2e.modul;
    app = e2e.app;
    sunucu = e2e.sunucu;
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
}

/**
 * Aktarımın eklediği birimler, partiler ve kişiler silinir. SABİT birimler silinmez:
 * rol ataması onların kimliğine bağlı (şema unit_id boş bırakmaya izin vermiyor).
 */
async function temizle(): Promise<void> {
  const b = `(SELECT id FROM people.import_batches WHERE tenant_id = ${Number(tenantId)})`;
  const k = `(SELECT id FROM people.persons WHERE tenant_id = ${Number(tenantId)})`;
  await pool.query(`DELETE FROM people.import_rows WHERE batch_id IN ${b}`);
  await pool.query('DELETE FROM people.import_batches WHERE tenant_id = $1', [
    tenantId,
  ]);
  await pool.query('DELETE FROM sys.idempotency_keys WHERE tenant_id = $1', [
    tenantId,
  ]);
  await pool.query(
    `DELETE FROM people.unit_assignments WHERE person_id IN ${k}`,
  );
  await pool.query('DELETE FROM people.persons WHERE tenant_id = $1', [
    tenantId,
  ]);
  await pool.query(
    'DELETE FROM org.units WHERE tenant_id = $1 AND NOT (id = ANY($2::bigint[]))',
    [tenantId, sabitler()],
  );
}

const sabitler = () => [
  kokId,
  uretimId,
  kaliteId,
  satisId,
  bosSubeId,
  disBirimId,
];

/**
 * Sabit ağaç: kök > (Üretim > Kalite, Satış, Boş Şube) + kapsam dışı ayrı kök.
 * Önceki koşudan kalan ağaç silinir; rol atamaları birimlere bağlı olduğu için önce
 * onlar kaldırılır, atamalarKur sonra yeniden kurar.
 */
async function agacKur(): Promise<void> {
  await pool.query(
    'DELETE FROM iam.role_assignments WHERE user_id = ANY($1::bigint[])',
    [[aktaranId, okurId]],
  );
  const b = `(SELECT id FROM people.import_batches WHERE tenant_id = ${Number(tenantId)})`;
  const k = `(SELECT id FROM people.persons WHERE tenant_id = ${Number(tenantId)})`;
  await pool.query(`DELETE FROM people.import_rows WHERE batch_id IN ${b}`);
  await pool.query('DELETE FROM people.import_batches WHERE tenant_id = $1', [
    tenantId,
  ]);
  await pool.query(
    `DELETE FROM people.unit_assignments WHERE person_id IN ${k}`,
  );
  await pool.query('DELETE FROM people.persons WHERE tenant_id = $1', [
    tenantId,
  ]);
  await pool.query('DELETE FROM org.units WHERE tenant_id = $1', [tenantId]);

  const ekle = async (
    ad: string,
    kod: string | null,
    yol: string,
    ustId: string | null,
  ) =>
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
      `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id)
       VALUES ($1,'E2E','Satışçı',$2) RETURNING id::text AS id`,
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
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Birim Aktarma','e2e-unit-imports-' || $1::text)
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [anahtar],
      )
    ).rows[0].id;

    const { PERMISSION_CATALOG } =
      await import('../../../../../src/common/security/permissions.js');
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

    const kullaniciKur = (email: string, ad: string, superAdmin: boolean) =>
      kullaniciYaz(c, tenantId, ozet, email, ad, superAdmin);

    aktaranId = await kullaniciKur(AKTARAN, 'E2E Birim Aktarımcısı', false);
    okurId = await kullaniciKur(OKUR, 'E2E Birim Okuru', false);

    const rolKur = (ad: string, izinler: string[]) =>
      rolYaz(c, tenantId, ad, izinler);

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
    await pool.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [
      userId,
    ]);
    await pool.query(
      `INSERT INTO iam.role_assignments
         (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
       VALUES ($1,$2,$3,$4::ltree,true,$5)`,
      [userId, rolId, kokId, KOK_PATH, userId],
    );
    await pool.query('DELETE FROM iam.special_grants WHERE user_id=$1', [
      userId,
    ]);
  };

  await ata(aktaranId, aktaranRolId);
  await ata(okurId, okurRolId);
}
