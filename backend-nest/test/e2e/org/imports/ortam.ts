// Ortak kurulum: içe aktarma e2e dosyalarının paylaştığı uygulama, kiracı, kullanıcılar ve yardımcılar.
// Her konu dosyası en üstte ortamiKur('<anahtar>') çağırır; anahtar kiracıyı ve e-postaları ayırır.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { AppModule } from '../../../../src/app.module.js';
import { ApiExceptionFilter } from '../../../../src/common/http/api-exception.filter.js';
import { govdeSinirlariniKur } from '../../../../src/common/http/body-limits.js';
import { LoginRateLimitGuard } from '../../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../../src/modules/auth/lib/password.js';
import { PeopleCryptoService } from '../../../../src/modules/people/services/people-crypto.service.js';
import { cerez, kullaniciYaz, rolYaz } from '../../../helpers/e2e.js';

/** Süper yönetici: kapsam sınırı yok, her izni var. */
export let ADMIN: string;
/** people.manage + people.import: kapsamı kök birimin alt ağacı. */
export let AKTARAN: string;
/** Yalnız people.manage: içe aktarma ucuna giremez. */
export let OKUR: string;
export const PAROLA = 'E2eParola123';

let KOK_PATH: string;
let DIS_PATH: string;

export let app: NestExpressApplication;
export let pool: Pool;
export let sunucu: ReturnType<typeof request>;
export let hizSiniri: LoginRateLimitGuard;
export let sifre: PeopleCryptoService;

export let tenantId: string;
export let kokId: string;
export let uretimId: string;
export let satisId: string;
export let disBirimId: string;
export let statikGrupId: string;

/** Sabit kurgu. */
export let kilitliId: string; // entegrasyondan gelen kayıt: Excel ile değiştirilemez
export let mevcutId: string; // sicili S-100 olan aktif kişi
export const MEVCUT_TEL = '+905551230001';
export const KILITLI_TEL = '+905551230002';

export async function giris(email: string): Promise<string> {
  const res = await sunucu
    .post('/api/auth/login')
    .send({ email, password: PAROLA })
    .expect(200);
  return cerez(res);
}

/** Sözleşmedeki ImportRow; testler yalnız değişen alanı verir. */
export function satir(ustu: Record<string, unknown> = {}) {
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

export async function onizleme(
  oturum: string,
  satirlar: Record<string, unknown>[],
  hash = `h-${Math.random()}`,
): Promise<{
  id: string;
  rows: {
    rowNo: number;
    status: string;
    errors: { message: string }[];
    warnings: string[];
    candidates: { id: string }[];
  }[];
  counts: Record<string, number>;
  previousUpload: string | null;
}> {
  const res = await sunucu
    .post('/api/imports/preview')
    .set('Cookie', oturum)
    .send({ fileName: 'personel.xlsx', hash, rows: satirlar })
    .expect(200);
  return res.body;
}

export async function uygula(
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
export async function kisiTohumla(veri: {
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

export async function ham(id: string) {
  const r = await pool.query(
    `SELECT first_name, last_name, people.primary_role(id) AS type, unit_id::text AS unit_id, external_ref, status, source,
            phone_last4, sms_ok, wa_ok, email_ok,
            (phone_enc IS NOT NULL) AS tel_sifreli, (email_enc IS NOT NULL) AS eposta_sifreli
       FROM people.persons WHERE id = $1`,
    [id],
  );
  return r.rows[0]!;
}

export async function kisiBul(ref: string) {
  const r = await pool.query<{ id: string }>(
    `SELECT id::text AS id FROM people.persons WHERE tenant_id = $1 AND external_ref = $2`,
    [tenantId, ref],
  );
  return r.rows[0]?.id ?? null;
}

export async function parti(id: string) {
  const r = await pool.query(
    `SELECT state, file_name, added_ct, updated_ct, skipped_ct, deactivated_ct, error_ct,
            (content_hash IS NOT NULL) AS hash_var, (file_id IS NULL) AS dosya_yok
       FROM people.import_batches WHERE id = $1`,
    [id],
  );
  return r.rows[0]!;
}

export async function partiSatirlari(id: string) {
  const r = await pool.query<{
    row_no: number;
    outcome: string | null;
    person_id: string | null;
  }>(
    `SELECT row_no, outcome, person_id::text AS person_id FROM people.import_rows
      WHERE batch_id = $1 ORDER BY row_no`,
    [id],
  );
  return r.rows;
}

export async function gecmis(personId: string) {
  const r = await pool.query<{
    field: string;
    old_value: string | null;
    new_value: string | null;
    reason: string | null;
  }>(
    `SELECT field, old_value, new_value, reason FROM people.person_history
      WHERE person_id = $1 ORDER BY id`,
    [personId],
  );
  return r.rows;
}

export async function denetim(action: string) {
  const r = await pool.query<{
    action: string;
    meta: Record<string, unknown> | null;
  }>(
    `SELECT action, meta FROM audit.log WHERE tenant_id = $1 AND action = $2 ORDER BY id DESC LIMIT 3`,
    [tenantId, action],
  );
  return r.rows;
}
let slug: string;

/** Kiracıyı, kullanıcıları ve test kancalarını kaydeder; anahtar kiracıyı ve e-postaları dosyaya özel yapar. */
export function ortamiKur(anahtar: string): void {
  const yolEki = anahtar.replace(/-/g, '_');
  slug = `e2e-imports-${anahtar}`;
  ADMIN = `e2e-imports-${anahtar}-admin@ozbag.local`;
  AKTARAN = `e2e-imports-${anahtar}-manager@ozbag.local`;
  OKUR = `e2e-imports-${anahtar}-reader@ozbag.local`;
  KOK_PATH = `e2e_imports_${yolEki}_kok`;
  DIS_PATH = `e2e_imports_${yolEki}_dis`;
  beforeAll(async () => {
    const modul = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = modul.createNestApplication<NestExpressApplication>({
      logger: ['error'],
    });
    app.use(cookieParser());
    govdeSinirlariniKur(app); // main.ts ile aynı gövde sınırları
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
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
}

async function temizle(): Promise<void> {
  const k = `(SELECT id FROM people.persons WHERE tenant_id = ${Number(tenantId)})`;
  const b = `(SELECT id FROM people.import_batches WHERE tenant_id = ${Number(tenantId)})`;
  await pool.query(`DELETE FROM people.import_rows WHERE batch_id IN ${b}`);
  await pool.query('DELETE FROM people.import_batches WHERE tenant_id = $1', [
    tenantId,
  ]);
  await pool.query('DELETE FROM people.import_layouts WHERE tenant_id = $1', [
    tenantId,
  ]);
  await pool.query('DELETE FROM sys.idempotency_keys WHERE tenant_id = $1', [
    tenantId,
  ]);
  await pool.query(`DELETE FROM people.group_members WHERE person_id IN ${k}`);
  await pool.query(`DELETE FROM people.person_history WHERE person_id IN ${k}`);
  await pool.query(
    `DELETE FROM people.unit_assignments WHERE person_id IN ${k}`,
  );
  await pool.query('DELETE FROM people.persons WHERE tenant_id = $1', [
    tenantId,
  ]);
}

/** Test kiracısı, izinler, birimler, grup, üç kullanıcı ve rol atamaları. */
async function veriKur(): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');

    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E İçe Aktarma',$1)
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [slug],
      )
    ).rows[0].id;

    const { PERMISSION_CATALOG } =
      await import('../../../../src/common/security/permissions.js');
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

    const rolKur = (ad: string, izinler: string[]) =>
      rolYaz(c, tenantId, ad, izinler);

    const aktaranRol = await rolKur('E2E Aktarım Yetkisi', [
      'people.manage',
      'people.import',
    ]);
    const okurRol = await rolKur('E2E Aktarım Okuma', ['people.manage']);

    const atama = async (userId: string, rolId: string) => {
      await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [
        userId,
      ]);
      await c.query(
        `INSERT INTO iam.role_assignments
           (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
         VALUES ($1,$2,$3,$4::ltree,true,$5)`,
        [userId, rolId, kokId, KOK_PATH, adminId],
      );
      await c.query('DELETE FROM iam.special_grants WHERE user_id=$1', [
        userId,
      ]);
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
