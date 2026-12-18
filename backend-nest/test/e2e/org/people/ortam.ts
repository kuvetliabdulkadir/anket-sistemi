// Kişi uçları e2e testlerinin ortak ortamı: Nest uygulaması, kiracı kurgusu, giriş ve yardımcılar.
// Her konu dosyası en üstte ortamiKur('<anahtar>') çağırır; anahtar kiracı ve kullanıcı adlarına
// girer, böylece dosyalar paralel koşsa da birbirinin verisine değmez.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Pool } from 'pg';
import type request from 'supertest';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { LoginRateLimitGuard } from '../../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../../src/modules/auth/lib/password.js';
import { PeopleCryptoService } from '../../../../src/modules/people/services/people-crypto.service.js';
import { cerez, rolYaz } from '../../../helpers/e2e.js';
import { E2eUygulama } from '../../../helpers/e2e-app.js';

/** Süper yönetici: kapsam sınırı yok, her izni var (TOTP kurulu değil). */
export let ADMIN: string;
/** people.manage: kapsamı kök birimin alt ağacı. Telefonu açma izni YOK. */
export let YONETICI: string;
/** people.manage + people.revealPhone: hassas izin, TOTP kurar. */
export let ACAN: string;
/** Yalnız rapor izni: kişi listesini hiç göremez. */
export let OKUR: string;
export const PAROLA = 'E2eParola123';

export let KOK_PATH: string;
/** Kapsam dışı kök: YONETICI'nin kapsamı KOK_PATH alt ağacı olduğu için burayı görmez. */
export let DIS_PATH: string;

export let app: NestExpressApplication;
export let pool: Pool;
export let sunucu: ReturnType<typeof request>;
export let hizSiniri: LoginRateLimitGuard;
export let sifre: PeopleCryptoService;

export let tenantId: string;
export let acanId: string;
export let kokId: string;
export let uretimId: string;
export let satisId: string;
/** Pasif birim: kişi eklenemez, pasif kişi buradan aktifleştirilemez. */
export let pasifBirimId: string;
/** Kapsam dışı birim (ayrı kök). */
export let disBirimId: string;
export let statikGrupId: string;
export let dinamikGrupId: string;
export let turId: string;

/** Kurguda sabit duran kayıtlar; her beforeEach'te yeniden kurulur. */
export let kilitliId: string;
export let disKisiId: string;
export const KILITLI_TEL = '+905551110011';
export const DIS_TEL = '+905551110022';

export async function giris(email: string): Promise<string> {
  const res = await sunucu
    .post('/api/auth/login')
    .send({ email, password: PAROLA })
    .expect(200);
  return cerez(res);
}

/** Sözleşmedeki PersonBody; testler yalnız değişen alanı verir. */
export function govde(ustu: Record<string, unknown> = {}) {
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

export async function kisiEkle(
  oturum: string,
  alanlar: Record<string, unknown> = {},
): Promise<string> {
  const res = await sunucu
    .post('/api/people')
    .set('Cookie', oturum)
    .send(govde(alanlar))
    .expect(201);
  return res.body.id as string;
}

/** Sürüm damgası (updated_at): düzenlemede gövdeye konur. */
export async function surum(oturum: string, id: string): Promise<string> {
  const res = await sunucu
    .get(`/api/people/${id}`)
    .set('Cookie', oturum)
    .expect(200);
  return res.body.version as string;
}

/**
 * Kişiyi doğrudan veritabanına yazar: API'nin yazamadığı durumlar için
 * (entegrasyon kaynağı, kapsam dışı birim, pasif kayıt).
 */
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

export async function totpSil(): Promise<void> {
  await pool.query('DELETE FROM iam.totp_recovery_codes WHERE user_id = $1', [
    acanId,
  ]);
  await pool.query('DELETE FROM iam.user_totp WHERE user_id = $1', [acanId]);
}

/** Kişinin veritabanındaki ham satırı (şifreleme ve kolon kontrolleri için). */
export async function ham(id: string) {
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
export async function acikAtama(id: string): Promise<string | null> {
  const r = await pool.query<{ unit_id: string }>(
    `SELECT unit_id::text AS unit_id FROM people.unit_assignments
      WHERE person_id = $1 AND valid_to IS NULL`,
    [id],
  );
  return r.rows[0]?.unit_id ?? null;
}

export async function denetim(action: string, subjectId?: string) {
  const r = await pool.query<{
    action: string;
    meta: Record<string, string> | null;
    subject_id: string | null;
  }>(
    `SELECT action, meta, subject_id FROM audit.log
      WHERE tenant_id = $1 AND action = $2 ${subjectId ? 'AND subject_id = $3' : ''}
      ORDER BY id DESC LIMIT 5`,
    subjectId ? [tenantId, action, subjectId] : [tenantId, action],
  );
  return r.rows;
}

/** Testlerden önce/sonra çalışacak kancaları kaydeder; her konu dosyası bir kez çağırır. */
export function ortamiKur(anahtar: string): void {
  beforeAll(async () => {
    ADMIN = `e2e-people-${anahtar}-admin@ozbag.local`;
    YONETICI = `e2e-people-${anahtar}-manager@ozbag.local`;
    ACAN = `e2e-people-${anahtar}-revealer@ozbag.local`;
    OKUR = `e2e-people-${anahtar}-reader@ozbag.local`;
    const yol = anahtar.replace(/-/g, '_');
    KOK_PATH = `e2e_people_${yol}_kok`;
    DIS_PATH = `e2e_people_${yol}_dis`;

    const e2e = await E2eUygulama.baslat({ logger: ['error'], pool: false });
    const modul = e2e.modul;
    app = e2e.app;
    sunucu = e2e.sunucu;
    hizSiniri = modul.get(LoginRateLimitGuard, { strict: false });
    sifre = modul.get(PeopleCryptoService, { strict: false });
    pool = new Pool({ connectionString: process.env.DATABASE_URL });
    await veriKur(anahtar);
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
}

async function kisileriTemizle(): Promise<void> {
  const k = `(SELECT id FROM people.persons WHERE tenant_id = ${Number(tenantId)})`;
  await pool.query(`DELETE FROM people.group_members WHERE person_id IN ${k}`);
  await pool.query(`DELETE FROM people.person_history WHERE person_id IN ${k}`);
  await pool.query(
    `DELETE FROM people.unit_assignments WHERE person_id IN ${k}`,
  );
  await pool.query('DELETE FROM people.persons WHERE tenant_id = $1', [
    tenantId,
  ]);
}

/** Test kiracısı, izinler, birimler, gruplar, dört kullanıcı ve rol atamaları. */
async function veriKur(anahtar: string): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');

    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Kişiler',$1)
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [`e2e-people-${anahtar}`],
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
    pasifBirimId = await birimKur(
      'E2EPPAS',
      'Kapalı Şube',
      `${KOK_PATH}.kapali`,
      kokId,
    );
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
          [
            tenantId,
            ad,
            dinamik,
            dinamik ? JSON.stringify({ type: 'employee' }) : null,
          ],
        )
      ).rows[0].id as string;

    statikGrupId = await grupKur('E2E Statik Grup', false);
    dinamikGrupId = await grupKur('E2E Dinamik Grup', true);

    const kullaniciKur = async (
      email: string,
      ad: string,
      superAdmin: boolean,
    ) => {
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

    const adminId = await kullaniciKur(ADMIN, 'E2E Kişi Admini', true);
    const yoneticiId = await kullaniciKur(
      YONETICI,
      'E2E Rehber Sorumlusu',
      false,
    );
    acanId = await kullaniciKur(ACAN, 'E2E Numara Açan', false);
    const okurId = await kullaniciKur(OKUR, 'E2E Kişi Okuru', false);

    const rolKur = (ad: string, izinler: string[]) =>
      rolYaz(c, tenantId, ad, izinler);

    const yoneticiRol = await rolKur('E2E Kişi Yönet', ['people.manage']);
    const acanRol = await rolKur('E2E Kişi Aç', [
      'people.manage',
      'people.revealPhone',
    ]);
    const okurRol = await rolKur('E2E Kişi Oku', ['report.view']);

    const atama = async (userId: string, rolId: string) => {
      await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [
        userId,
      ]);
      await c.query(
        `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
         VALUES ($1,$2,$3,$4::ltree,true,$5)`,
        [userId, rolId, kokId, KOK_PATH, adminId],
      );
      await c.query('DELETE FROM iam.special_grants WHERE user_id=$1', [
        userId,
      ]);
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
