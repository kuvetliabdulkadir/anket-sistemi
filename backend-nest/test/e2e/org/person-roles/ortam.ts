// Kişi rolü e2e dosyalarının ortak kurulumu: kurum, kullanıcılar, yardımcılar.
// Dosyalar paralel koşar; her dosya ortamiKur(anahtar) ile kendi kurumunu ve e-postalarını kurar.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { LoginRateLimitGuard } from '../../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../../src/modules/auth/lib/password.js';
import { cerez } from '../../../helpers/e2e.js';
import { E2eUygulama } from '../../../helpers/e2e-app.js';

export const PAROLA = 'E2eParola123';
export let ADMIN: string;
/** Süper admin değil: rolleri GÖRÜR, yazamaz. */
export let OKUR: string;

export let app: NestExpressApplication;
export let pool: Pool;
export let sunucu: ReturnType<typeof request>;
export let hizSiniri: LoginRateLimitGuard;
export let tenantId: string;
export let birimId: string;

export async function giris(email: string): Promise<string> {
  const res = await sunucu
    .post('/api/auth/login')
    .send({ email, password: PAROLA })
    .expect(200);
  return cerez(res);
}

export async function rolEkle(
  oturum: string,
  ustu: Record<string, unknown> = {},
): Promise<{ id: string; code: string }> {
  const res = await sunucu
    .post('/api/person-roles')
    .set('Cookie', oturum)
    .send({ code: 'taseron', name: 'Taşeron', sort: 40, ...ustu })
    .expect(201);
  return { id: res.body.id as string, code: res.body.code as string };
}

export function ortamiKur(anahtar: string): void {
  ADMIN = `e2e-roles-${anahtar}-admin@ozbag.local`;
  OKUR = `e2e-roles-${anahtar}-reader@ozbag.local`;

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
  });
}

/** Sistem dışı rolleri ve onlara bağlı kişileri siler; sistem rolleri durur. */
async function temizle(): Promise<void> {
  await pool.query(
    `DELETE FROM dist.invitations WHERE person_id IN
       (SELECT id FROM people.persons WHERE tenant_id = $1)`,
    [tenantId],
  );
  await pool.query(
    `DELETE FROM people.person_roles WHERE person_id IN
       (SELECT id FROM people.persons WHERE tenant_id = $1)`,
    [tenantId],
  );
  await pool.query(
    `DELETE FROM people.unit_assignments WHERE person_id IN
       (SELECT id FROM people.persons WHERE tenant_id = $1)`,
    [tenantId],
  );
  await pool.query(
    `DELETE FROM people.person_history WHERE person_id IN
       (SELECT id FROM people.persons WHERE tenant_id = $1)`,
    [tenantId],
  );
  await pool.query('DELETE FROM people.persons WHERE tenant_id = $1', [
    tenantId,
  ]);
  await pool.query(
    'DELETE FROM people.roles WHERE tenant_id = $1 AND NOT is_system',
    [tenantId],
  );
  await pool.query(
    `UPDATE people.roles SET status = 'active', name = CASE code
       WHEN 'employee' THEN 'Çalışan' WHEN 'customer' THEN 'Müşteri' ELSE 'Paydaş' END
     WHERE tenant_id = $1 AND is_system`,
    [tenantId],
  );
}

async function veriKur(anahtar: string): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');

    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Rol Ucu','e2e-roles-${anahtar}')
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
         VALUES ($1,'e2e-r-dept','E2E Departman','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;

    birimId = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,$2,'E2E Rol Kök','E2ERKOK',$3::ltree,0,NULL)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, turId, `e2e_roles_${anahtar.replace(/-/g, '_')}_kok`],
      )
    ).rows[0].id;

    const kullaniciKur = async (
      email: string,
      ad: string,
      admin: boolean,
    ): Promise<void> => {
      const v = await c.query(
        'SELECT id FROM iam.users WHERE tenant_id=$1 AND lower(email)=lower($2)',
        [tenantId, email],
      );
      if (v.rows[0]) {
        await c.query(
          `UPDATE iam.users SET password=$2, is_super_admin=$3, status='active',
                  deactivated_at=NULL, failed_login_count=0, locked_until=NULL,
                  must_change_password=false WHERE id=$1`,
          [v.rows[0].id, ozet, admin],
        );
        return;
      }
      await c.query(
        `INSERT INTO iam.users (tenant_id, name, email, password, is_super_admin)
         VALUES ($1,$2,$3,$4,$5)`,
        [tenantId, ad, email, ozet, admin],
      );
    };

    await kullaniciKur(ADMIN, 'E2E Rol Admini', true);
    await kullaniciKur(OKUR, 'E2E Rol Okuru', false);

    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}
