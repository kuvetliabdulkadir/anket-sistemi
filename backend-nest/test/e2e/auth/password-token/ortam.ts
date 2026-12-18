// Davet ve parola sıfırlama testlerinin ortak kurulumu: uygulama, kiracı ve süper yönetici.
// Her konu dosyası kendi anahtarıyla ortamiKur çağırır; kiracı ve e-postalar dosyaya özgüdür.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { LoginRateLimitGuard } from '../../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../../src/modules/auth/lib/password.js';
import { E2eUygulama } from '../../../helpers/e2e-app.js';

export const PAROLA = 'E2eParola123';
export const YENI_PAROLA = 'YeniParola456';
export let ADMIN = '';
let anahtar = '';

export let app: NestExpressApplication;
export let pool: Pool;
export let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
export let adminId: string;
export let tenantId: string;

export function cerez(res: request.Response): string {
  const b = res.headers['set-cookie'];
  const dizi = Array.isArray(b) ? b : b ? [b] : [];
  const satir = dizi.find((c) => c.startsWith('anket_session='));
  if (!satir) throw new Error('Oturum çerezi yanıtta yok');
  return satir.split(';')[0]!;
}

/** Bağlantı adresinden token değerini çıkarır. */
export function tokenOf(link: string): string {
  return link.split('/').pop()!;
}

export async function adminGiris(): Promise<string> {
  const res = await sunucu
    .post('/api/auth/login')
    .send({ email: ADMIN, password: PAROLA })
    .expect(200);
  return cerez(res);
}

/** Benzersiz e-posta: her test kendi kullanıcısını kursun, birbirini etkilemesin. */
let sayac = 0;
export const yeniEposta = () =>
  `e2e-davet-${anahtar}-${Date.now()}-${sayac++}@ozbag.local`;

export function ortamiKur(a: string): void {
  anahtar = a;
  ADMIN = `e2e-davet-${a}-admin@ozbag.local`;

  beforeAll(async () => {
    const e2e = await E2eUygulama.baslat({ pool: false });
    const modul = e2e.modul;
    app = e2e.app;
    sunucu = e2e.sunucu;
    hizSiniri = modul.get(LoginRateLimitGuard, { strict: false });
    pool = new Pool({ connectionString: process.env.DATABASE_URL });
    await veriKur();
  });

  afterAll(async () => {
    await pool?.end();
    await app?.close();
  });

  beforeEach(() => {
    hizSiniri.sifirla();
  });
}

async function veriKur(): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Davet',$1)
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [`e2e-davet-${anahtar}`],
      )
    ).rows[0].id;

    const v = await c.query(
      'SELECT id FROM iam.users WHERE tenant_id=$1 AND lower(email)=lower($2)',
      [tenantId, ADMIN],
    );
    if (v.rows[0]) {
      adminId = v.rows[0].id;
      await c.query(
        `UPDATE iam.users SET password=$2, is_super_admin=true, status='active', deactivated_at=NULL,
                failed_login_count=0, locked_until=NULL, must_change_password=false WHERE id=$1`,
        [adminId, ozet],
      );
    } else {
      adminId = (
        await c.query(
          `INSERT INTO iam.users (tenant_id, name, email, password, is_super_admin)
           VALUES ($1,'Davet Yöneticisi',$2,$3,true) RETURNING id`,
          [tenantId, ADMIN, ozet],
        )
      ).rows[0].id;
    }
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}
