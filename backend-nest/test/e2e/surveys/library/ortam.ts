// Soru bankası e2e dosyalarının ortak kurulumu: kurum, kullanıcılar, yardımcılar.
// Dosyalar paralel koşar; her dosya ortamiKur(anahtar) ile kendi kurumunu ve e-postalarını kurar.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { LoginRateLimitGuard } from '../../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../../src/modules/auth/lib/password.js';
import { cerez, kullaniciYaz, rolYaz } from '../../../helpers/e2e.js';
import { E2eUygulama } from '../../../helpers/e2e-app.js';

export const PAROLA = 'E2eParola123';
// E-postalar başka test dosyasıyla çakışmamalı: aynı e-posta iki kurumda olursa giriş reddedilir.
export let ADMIN: string;
export let ANKETCI: string;
export let DIGER: string;
/** Yalnız rapor izni: bankayı okur, kaydedemez. */
export let OKUR: string;
export let KOK_PATH: string;

export let app: NestExpressApplication;
export let pool: Pool;
export let sunucu: ReturnType<typeof request>;
export let hizSiniri: LoginRateLimitGuard;
export let tenantId: string;

export const SORU = {
  id: 'q1',
  type: 'single',
  text: '  Ekibimle   iyi çalışırım ',
  required: true,
  options: [
    { id: 'o1', label: 'Evet' },
    { id: 'o2', label: 'Hayır' },
  ],
};

export async function giris(email: string): Promise<string> {
  const res = await sunucu
    .post('/api/auth/login')
    .send({ email, password: PAROLA })
    .expect(200);
  return cerez(res);
}

export function ortamiKur(anahtar: string): void {
  ADMIN = `e2e-bank-${anahtar}-admin@ozbag.local`;
  ANKETCI = `e2e-bank-${anahtar}-creator@ozbag.local`;
  DIGER = `e2e-bank-${anahtar}-other@ozbag.local`;
  OKUR = `e2e-bank-${anahtar}-reader@ozbag.local`;
  KOK_PATH = `e2e_bank_${anahtar.replace(/-/g, '_')}_kok`;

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

async function temizle(): Promise<void> {
  if (!tenantId) return;
  await pool.query('DELETE FROM survey.library_items WHERE tenant_id = $1', [
    tenantId,
  ]);
  await pool.query('DELETE FROM survey.report_tags WHERE tenant_id = $1', [
    tenantId,
  ]);
  await pool.query(
    "DELETE FROM sys.settings WHERE tenant_id = $1 AND key = 'privacy.min_group_floor'",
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
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Soru Bankası',$1)
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [`e2e-survey-bank-${anahtar}`],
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
         VALUES ($1,'e2e-b-dept','E2E Departman','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;
    const kokId = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,$2,'E2E Kök','E2EBKOK',$3::ltree,0,NULL)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, turId, KOK_PATH],
      )
    ).rows[0].id;

    const adminId = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      ADMIN,
      'E2E Banka Admini',
      true,
    );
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
    const anketRol = await rolYaz(c, tenantId, 'E2E Banka Anket', [
      'survey.create',
    ]);
    await atama(
      await kullaniciYaz(
        c,
        tenantId,
        ozet,
        ANKETCI,
        'E2E Banka Anketçi',
        false,
      ),
      anketRol,
    );
    await atama(
      await kullaniciYaz(c, tenantId, ozet, DIGER, 'E2E Banka Diğer', false),
      anketRol,
    );
    await atama(
      await kullaniciYaz(c, tenantId, ozet, OKUR, 'E2E Banka Okur', false),
      await rolYaz(c, tenantId, 'E2E Banka Rapor', ['report.view']),
    );

    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}
