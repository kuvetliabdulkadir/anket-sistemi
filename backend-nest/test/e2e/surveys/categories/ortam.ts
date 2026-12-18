// Anket kategorisi e2e dosyalarının ortak kurulumu: kurum, kullanıcılar, yardımcılar.
// Dosyalar paralel koşar; her dosya ortamiKur(anahtar) ile kendi kurumunu ve e-postalarını kurar.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { LoginRateLimitGuard } from '../../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../../src/modules/auth/lib/password.js';
import { cerez, rolYaz } from '../../../helpers/e2e.js';
import { E2eUygulama } from '../../../helpers/e2e-app.js';

export const PAROLA = 'E2eParola123';
/** Süper admin: Ayarlar ekranını kullanır. */
export let ADMIN: string;
/** survey.create izni olan yönetici: kategori açabilir, Ayarlar'a giremez. */
export let ANKETCI: string;
/** İzni olmayan yönetici: yalnız listeyi görür. */
export let OKUR: string;
export let KOK_PATH: string;
/** Kurum dışı (tenant_id boş) sistem şablonunun adı; dosyalar birbirinin şablonunu silmesin diye anahtarlı. */
export let SISTEM_SABLON: string;

export let app: NestExpressApplication;
export let pool: Pool;
export let sunucu: ReturnType<typeof request>;
export let hizSiniri: LoginRateLimitGuard;
export let tenantId: string;
export let adminId: string;

export async function giris(email: string): Promise<string> {
  const res = await sunucu
    .post('/api/auth/login')
    .send({ email, password: PAROLA })
    .expect(200);
  return cerez(res);
}

export function ortamiKur(anahtar: string): void {
  ADMIN = `e2e-cat-${anahtar}-admin@ozbag.local`;
  ANKETCI = `e2e-cat-${anahtar}-creator@ozbag.local`;
  OKUR = `e2e-cat-${anahtar}-reader@ozbag.local`;
  KOK_PATH = `e2e_cat_${anahtar.replace(/-/g, '_')}_kok`;
  SISTEM_SABLON = `E2E Kat Sistem ${anahtar}`;

  beforeAll(async () => {
    const e2e = await E2eUygulama.baslat({ logger: ['error'], pool: false });
    const modul = e2e.modul;
    app = e2e.app;
    sunucu = e2e.sunucu;
    hizSiniri = modul.get(LoginRateLimitGuard, { strict: false });
    pool = new Pool({ connectionString: process.env.DATABASE_URL });
    await veriKur(anahtar);
  });

  afterAll(async () => {
    await temizle();
    await pool?.end();
    await app?.close();
  });

  beforeEach(async () => {
    hizSiniri.sifirla();
    await temizle();
  });
}

/** Testlerin açtığı anket, şablon ve kategorileri siler. */
async function temizle(): Promise<void> {
  if (!tenantId) return;
  await pool.query(
    `DELETE FROM survey.templates WHERE (tenant_id = $1 OR tenant_id IS NULL) AND name = $2`,
    [tenantId, SISTEM_SABLON],
  );
  await pool.query('DELETE FROM survey.surveys WHERE tenant_id = $1', [
    tenantId,
  ]);
  await pool.query('DELETE FROM survey.categories WHERE tenant_id = $1', [
    tenantId,
  ]);
}

async function veriKur(anahtar: string): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Kategoriler',$1)
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [`e2e-categories-${anahtar}`],
      )
    ).rows[0].id;

    const { PERMISSION_CATALOG } =
      await import('../../../../src/common/security/permissions.js');
    for (const izin of PERMISSION_CATALOG) {
      await c.query(
        `INSERT INTO iam.permissions (name, module, is_sensitive) VALUES ($1,$2,$3)
         ON CONFLICT (name) DO UPDATE SET module = EXCLUDED.module`,
        [izin.code, izin.group, izin.sensitive],
      );
    }

    const turId = (
      await c.query(
        `INSERT INTO org.unit_types (tenant_id, code, name, icon)
         VALUES ($1,'e2e-c-dept','E2E Departman','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;
    const kokId = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,$2,'E2E Kök','E2ECKOK',$3::ltree,0,NULL)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, turId, KOK_PATH],
      )
    ).rows[0].id;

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
    adminId = await kullaniciKur(ADMIN, 'E2E Kategori Admini', true);
    const anketciId = await kullaniciKur(ANKETCI, 'E2E Anketçi', false);
    const okurId = await kullaniciKur(OKUR, 'E2E Kategori Okuru', false);

    const rolKur = (ad: string, izinler: string[]) =>
      rolYaz(c, tenantId, ad, izinler);
    const atama = async (userId: string, rolId: string) => {
      await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [
        userId,
      ]);
      await c.query(
        `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
         VALUES ($1,$2,$3,$4::ltree,true,$5)`,
        [userId, rolId, kokId, KOK_PATH, adminId],
      );
    };
    await atama(
      anketciId,
      await rolKur('E2E Anket Oluşturma', ['survey.create']),
    );
    await atama(okurId, await rolKur('E2E Rapor Okuma', ['report.view']));

    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

/** Doğrudan SQL ile kategori açar (testin ön koşulu için). */
export async function kategoriKur(ad: string, active = true): Promise<string> {
  const r = await pool.query(
    `INSERT INTO survey.categories (tenant_id, name, active, created_by) VALUES ($1,$2,$3,$4) RETURNING id::text`,
    [tenantId, ad, active, adminId],
  );
  return r.rows[0].id;
}
