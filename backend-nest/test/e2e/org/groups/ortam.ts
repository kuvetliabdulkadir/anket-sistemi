// Grup e2e dosyalarının ortak kurulumu: kurum, birimler, kullanıcılar, yardımcılar.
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

/** Süper yönetici: her izni var, kapsam sınırı yok. */
export let ADMIN: string;
/** people.manage + groups.manage: grup yazabilir, kapsamı kök birimin alt ağacı. */
export let YONETICI: string;
/** Yalnız people.manage: grupları GÖRÜR, yazamaz (canEdit false). */
export let OKUR: string;
/** Rehber izni hiç yok (yalnız rapor): grupları göremez. */
export let OKURSUZ: string;

export let KOK_PATH: string;
/** YONETICI'nin kapsamı KOK_PATH alt ağacı; burası onun dışında kalır. */
export let DIS_PATH: string;

export let app: NestExpressApplication;
export let pool: Pool;
export let sunucu: ReturnType<typeof request>;
export let hizSiniri: LoginRateLimitGuard;
export let tenantId: string;
export let kokId: string;
export let altId: string;
export let disId: string;

export async function giris(email: string): Promise<string> {
  const res = await sunucu
    .post('/api/auth/login')
    .send({ email, password: PAROLA })
    .expect(200);
  return cerez(res);
}

/** Sözleşmedeki GroupBody; testler yalnız değişen alanı verir. */
export function govde(ustu: Record<string, unknown> = {}) {
  return {
    name: 'Deneme Grubu',
    description: '',
    kind: 'static',
    rules: [],
    memberIds: [],
    ...ustu,
  };
}

export async function grupEkle(
  oturum: string,
  ustu: Record<string, unknown> = {},
): Promise<{ id: string; version: number }> {
  const res = await sunucu
    .post('/api/groups')
    .set('Cookie', oturum)
    .send(govde(ustu))
    .expect(201);
  return { id: res.body.id as string, version: res.body.version as number };
}

export async function kisiEkle(
  oturum: string,
  ad: string,
  tel: string,
): Promise<string> {
  const res = await sunucu
    .post('/api/people')
    .set('Cookie', oturum)
    .send({
      type: 'employee',
      firstName: ad,
      lastName: 'Üye',
      phone: tel,
      email: '',
      externalRef: '',
      unitId: kokId,
      smsOk: true,
      whatsappOk: false,
      groupIds: [],
    })
    .expect(201);
  return res.body.id as string;
}

export function ortamiKur(anahtar: string): void {
  const alt = anahtar.replace(/-/g, '_');
  ADMIN = `e2e-groups-${anahtar}-admin@ozbag.local`;
  YONETICI = `e2e-groups-${anahtar}-manager@ozbag.local`;
  OKUR = `e2e-groups-${anahtar}-reader@ozbag.local`;
  OKURSUZ = `e2e-groups-${anahtar}-outsider@ozbag.local`;
  KOK_PATH = `e2e_groups_${alt}_kok`;
  DIS_PATH = `e2e_groups_${alt}_dis`;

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

async function temizle(): Promise<void> {
  const k = `(SELECT id FROM people.persons WHERE tenant_id = ${Number(tenantId)})`;
  await pool.query(`DELETE FROM people.group_members WHERE person_id IN ${k}`);
  await pool.query(
    'DELETE FROM people.group_members WHERE group_id IN (SELECT id FROM people.groups WHERE tenant_id = $1)',
    [tenantId],
  );
  await pool.query(`DELETE FROM people.person_history WHERE person_id IN ${k}`);
  await pool.query(
    `DELETE FROM people.unit_assignments WHERE person_id IN ${k}`,
  );
  await pool.query('DELETE FROM people.persons WHERE tenant_id = $1', [
    tenantId,
  ]);
  await pool.query('DELETE FROM people.groups WHERE tenant_id = $1', [
    tenantId,
  ]);
}

/** Kiracı, izinler, iki birim ve üç kullanıcı. */
async function veriKur(anahtar: string): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');

    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Gruplar','e2e-groups-${anahtar}')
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
         VALUES ($1,'e2e-g-dept','E2E Departman','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;

    kokId = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,$2,'E2E Grup Kök','E2EGKOK',$3::ltree,0,NULL)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, turId, KOK_PATH],
      )
    ).rows[0].id;

    altId = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,$2,'E2E Grup Alt','E2EGALT',$3::ltree,1,$4)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, turId, `${KOK_PATH}.alt`, kokId],
      )
    ).rows[0].id;

    disId = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,$2,'E2E Grup Dış','E2EGDIS',$3::ltree,0,NULL)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, turId, DIS_PATH],
      )
    ).rows[0].id;

    const kullaniciKur = async (
      email: string,
      ad: string,
      admin: boolean,
    ): Promise<string> => {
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
        return v.rows[0].id as string;
      }
      const eklenen = await c.query(
        `INSERT INTO iam.users (tenant_id, name, email, password, is_super_admin)
         VALUES ($1,$2,$3,$4,$5) RETURNING id`,
        [tenantId, ad, email, ozet, admin],
      );
      return eklenen.rows[0].id as string;
    };

    const adminId = await kullaniciKur(ADMIN, 'E2E Grup Admini', true);
    const yoneticiId = await kullaniciKur(
      YONETICI,
      'E2E Grup Yöneticisi',
      false,
    );
    const okurId = await kullaniciKur(OKUR, 'E2E Grup Okuru', false);
    const okursuzId = await kullaniciKur(OKURSUZ, 'E2E Rehber Dışı', false);

    const rolKur = (ad: string, izinler: string[]) =>
      rolYaz(c, tenantId, ad, izinler);

    const yazanRol = await rolKur('E2E Grup Yaz', [
      'people.manage',
      'groups.manage',
    ]);
    const okurRol = await rolKur('E2E Grup Oku', ['people.manage']);
    const okursuzRol = await rolKur('E2E Grup Dışı', ['report.view']);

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

    await atama(yoneticiId, yazanRol);
    await atama(okurId, okurRol);
    await atama(okursuzId, okursuzRol);

    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}
