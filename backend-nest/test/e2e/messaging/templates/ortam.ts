// Mesaj şablonu testlerinin ortak kurulumu: uygulama, kurum, yöneticiler ve yardımcılar.
// Her konu dosyası en üstte ortamiKur('<anahtar>') çağırır; anahtar kurum ve kullanıcı adlarını ayırır.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { LoginRateLimitGuard } from '../../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../../src/modules/auth/lib/password.js';
import { cerez, kullaniciYaz, rolYaz } from '../../../helpers/e2e.js';
import { E2eUygulama } from '../../../helpers/e2e-app.js';

const PAROLA = 'E2eParola123';

/** Süper admin: her şeyi yapabilir. */
export let ADMIN: string;
/** messageTemplates.manage izni olan yönetici (süper admin DEĞİL). */
export let SABLONCU: string;
/** İzni olmayan yönetici. */
export let OKUR: string;

export let pool: Pool;
export let sunucu: ReturnType<typeof request>;
export let tenantId: string;

let app: NestExpressApplication;
let hizSiniri: LoginRateLimitGuard;

export async function giris(email: string): Promise<string> {
  const res = await sunucu
    .post('/api/auth/login')
    .send({ email, password: PAROLA })
    .expect(200);
  return cerez(res);
}

export function govde(ustu: Record<string, unknown> = {}) {
  return {
    name: 'Davet SMS',
    kind: 'invite',
    channel: 'sms',
    text: 'Merhaba {ad}, {anket_adi} anketimize katılmanızı rica ederiz: {link}',
    corporate: true,
    ...ustu,
  };
}

export function ortamiKur(anahtar: string) {
  ADMIN = `e2e-tpl-${anahtar}-admin@ozbag.local`;
  SABLONCU = `e2e-tpl-${anahtar}-manager@ozbag.local`;
  OKUR = `e2e-tpl-${anahtar}-reader@ozbag.local`;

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
    await pool.query(
      'DELETE FROM dist.message_templates WHERE tenant_id = $1',
      [tenantId],
    );
  });
}

async function veriKur(anahtar: string): Promise<void> {
  const kokPath = `e2e_tpl_kok_${anahtar}`;
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');

    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Şablonlar','e2e-templates-${anahtar}')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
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
         VALUES ($1,'e2e-t-dept','E2E Departman','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;

    const kokId = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,$2,'E2E Kök','E2ETKOK',$3::ltree,0,NULL)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, turId, kokPath],
      )
    ).rows[0].id;

    const kullaniciKur = (email: string, ad: string, superAdmin: boolean) =>
      kullaniciYaz(c, tenantId, ozet, email, ad, superAdmin);

    const adminId = await kullaniciKur(ADMIN, 'E2E Şablon Admini', true);
    const sabloncuId = await kullaniciKur(SABLONCU, 'E2E Şabloncu', false);
    const okurId = await kullaniciKur(OKUR, 'E2E Şablon Okuru', false);

    const rolKur = (ad: string, izinler: string[]) =>
      rolYaz(c, tenantId, ad, izinler);

    const sablonRol = await rolKur('E2E Şablon Yetkisi', [
      'messageTemplates.manage',
    ]);
    const okurRol = await rolKur('E2E Şablon Okuma', ['report.view']);

    const atama = async (userId: string, rolId: string) => {
      await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [
        userId,
      ]);
      await c.query(
        `INSERT INTO iam.role_assignments
           (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
         VALUES ($1,$2,$3,$4::ltree,true,$5)`,
        [userId, rolId, kokId, kokPath, adminId],
      );
    };

    await atama(sabloncuId, sablonRol);
    await atama(okurId, okurRol);

    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}
