// Yöneticiler e2e dosyalarının ortak kurulumu: kurum, kullanıcılar, hazır paket, yardımcılar.
// Dosyalar paralel koşar; her dosya ortamiKur(anahtar) ile kendi kurumunu ve e-postalarını kurar.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { LoginRateLimitGuard } from '../../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../../src/modules/auth/lib/password.js';
import { cerez, kullaniciYaz } from '../../../helpers/e2e.js';
import { E2eUygulama } from '../../../helpers/e2e-app.js';

export const PAROLA = 'E2eParola123';

/** Süper yönetici: Yöneticiler ekranı yalnız onda açık. */
export let ADMIN: string;
/** Her izni olan ama süper admin OLMAYAN kullanıcı: paketleri göremez. */
export let YONETICI: string;
export let KOK_PATH: string;
/** Kök birimin altındaki ve dışındaki birimlerin yolları (anahtara göre tekil). */
export let ALT_PATH: string;
export let DIS_PATH: string;
/** Dosya anahtarı: tekil olması gereken her değere (e-posta, kod) eklenir. */
export let ANAHTAR: string;

export let app: NestExpressApplication;
export let pool: Pool;
export let sunucu: ReturnType<typeof request>;
export let hizSiniri: LoginRateLimitGuard;

export let tenantId: string;
export let kokId: string;
export let adminId: string;
export let yoneticiId: string;
/** Hazır paket (is_system): düzenlenemez, yalnız kopyalanabilir. */
export let hazirPaketId: string;

export async function giris(email: string): Promise<string> {
  const res = await sunucu
    .post('/api/auth/login')
    .send({ email, password: PAROLA })
    .expect(200);
  return cerez(res);
}

export function govde(ustu: Record<string, unknown> = {}) {
  return {
    name: 'Satış Müdürü',
    description: 'Bayi anketlerini gönderir ve raporlarını görür',
    permissions: ['dispatch.send', 'report.view'],
    ...ustu,
  };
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

/**
 * Kancaları kaydeder. Her testten önce kurumun paketleri ve atamaları silinip sabit kurgu
 * yeniden kurulur. Kullanıcılar ve denetim kayıtları SİLİNMEZ: audit.log değiştirilemez.
 */
export function ortamiKur(anahtar: string): void {
  const alt = anahtar.replace(/-/g, '_');
  ANAHTAR = anahtar;
  ADMIN = `e2e-managers-${anahtar}-admin@ozbag.local`;
  YONETICI = `e2e-managers-${anahtar}-user@ozbag.local`;
  KOK_PATH = `e2e_managers_${alt}_kok`;
  ALT_PATH = `${KOK_PATH}.e2malt`;
  DIS_PATH = `e2mdis_${alt}`;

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
    await pool?.end();
    await app?.close();
  });

  beforeEach(async () => {
    hizSiniri.sifirla();
    await temizle();

    // Hazır paket: düzenlenemez, kopyalanabilir.
    hazirPaketId = (
      await pool.query(
        `INSERT INTO iam.roles (tenant_id, name, description, is_system)
         VALUES ($1,'E2E Hazır Paket','Değiştirilemez paket',true) RETURNING id::text AS id`,
        [tenantId],
      )
    ).rows[0].id;
    await pool.query(
      `INSERT INTO iam.role_permissions (role_id, permission_id)
       SELECT $1, id FROM iam.permissions WHERE name = ANY($2::text[])`,
      [hazirPaketId, ['report.view']],
    );
  });
}

async function temizle(): Promise<void> {
  const r = `(SELECT id FROM iam.roles WHERE tenant_id = ${Number(tenantId)})`;
  const u = `(SELECT id FROM iam.users WHERE tenant_id = ${Number(tenantId)})`;
  const k = `(SELECT id FROM people.persons WHERE tenant_id = ${Number(tenantId)})`;
  await pool.query(`DELETE FROM iam.role_assignments WHERE role_id IN ${r}`);
  await pool.query(`DELETE FROM iam.role_permissions WHERE role_id IN ${r}`);
  await pool.query('DELETE FROM iam.roles WHERE tenant_id = $1', [tenantId]);
  await pool.query(`DELETE FROM iam.special_grants WHERE user_id IN ${u}`);
  // Hiyerarşi testten teste sızmasın.
  await pool.query(
    'UPDATE iam.users SET parent_id = NULL WHERE tenant_id = $1',
    [tenantId],
  );
  await pool.query(
    `DELETE FROM people.unit_assignments WHERE person_id IN ${k}`,
  );
  await pool.query('DELETE FROM people.persons WHERE tenant_id = $1', [
    tenantId,
  ]);
}

/** Test kiracısı, izinler, bir birim ve iki kullanıcı. */
async function veriKur(anahtar: string): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');

    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Yöneticiler',$1)
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [`e2e-managers-${anahtar}`],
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
         VALUES ($1,'e2e-m-dept','E2E Departman','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;

    kokId = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,$2,'E2E Kök','E2EMKOK',$3::ltree,0,NULL)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, turId, KOK_PATH],
      )
    ).rows[0].id;

    const kullaniciKur = (email: string, ad: string, superAdmin: boolean) =>
      kullaniciYaz(c, tenantId, ozet, email, ad, superAdmin);

    adminId = await kullaniciKur(ADMIN, 'E2E Yönetici Admini', true);
    yoneticiId = await kullaniciKur(YONETICI, 'E2E Sıradan Yönetici', false);

    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}
