// İşlem günlüğü testlerinin ortak kurulumu: uygulama, kiracı, admin, yönetici ve ham kayıt yazıcı.
// Her konu dosyası kendi anahtarıyla ortamiKur çağırır; kiracı ve e-postalar dosyaya özgüdür.
//
// audit.log SİLİNEMEZ (yalnız ekleme kabul eden tablo), bu yüzden testler kendi yazdıkları
// kayıtları kimliklerinden bulur; "listede şu kadar satır var" gibi kesin sayı beklentisi kurulamaz.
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
export let ADMIN = '';
export let YONETICI = '';
let anahtar = '';

export let app: NestExpressApplication;
export let pool: Pool;
export let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;

export let tenantId: string;
export let adminId: string;
export let yoneticiId: string;

export async function giris(email: string): Promise<string> {
  const res = await sunucu
    .post('/api/auth/login')
    .send({ email, password: PAROLA })
    .expect(200);
  return cerez(res);
}

/**
 * Günlüğe doğrudan kayıt yazar. prev_hash ELLE bağlanır: auth e2e testi zincirin
 * kopmadığını BÜTÜN kiracılarda doğruluyor, bu yüzden ham satır da önceki satırın
 * hash'ine bağlanmak zorunda. Hash değerinin kendisi rastgele; bu test zincirin
 * bağını sınıyor, hash hesabını değil (onu npm run audit:verify yapıyor).
 */
export async function kayit(veri: {
  actorId: string | null;
  action: string;
  subjectType?: string | null;
  subjectId?: string | null;
  meta?: Record<string, unknown> | null;
  ip?: string | null;
  gunOnce?: number;
}): Promise<string> {
  const r = await pool.query<{ id: string }>(
    `INSERT INTO audit.log (tenant_id, actor_id, action, subject_type, subject_id, meta, ip,
                            prev_hash, hash, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,
             (SELECT hash FROM audit.log WHERE tenant_id = $1 ORDER BY id DESC LIMIT 1),
             sha256(random()::text::bytea), now() - ($8 || ' days')::interval)
     RETURNING id::text AS id`,
    [
      tenantId,
      veri.actorId,
      veri.action,
      veri.subjectType ?? null,
      veri.subjectId ?? null,
      veri.meta ? JSON.stringify(veri.meta) : null,
      veri.ip ?? null,
      veri.gunOnce ?? 0,
    ],
  );
  return r.rows[0]!.id;
}

export function ortamiKur(a: string): void {
  anahtar = a;
  ADMIN = `e2e-audit-${a}-admin@ozbag.local`;
  YONETICI = `e2e-audit-${a}-user@ozbag.local`;

  beforeAll(async () => {
    const e2e = await E2eUygulama.baslat({ logger: ['error'], pool: false });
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
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Günlük',$1)
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [`e2e-audit-${anahtar}`],
      )
    ).rows[0].id;

    const kullaniciKur = (email: string, ad: string, superAdmin: boolean) =>
      kullaniciYaz(c, tenantId, ozet, email, ad, superAdmin);

    adminId = await kullaniciKur(ADMIN, 'E2E Günlük Admini', true);
    yoneticiId = await kullaniciKur(YONETICI, 'E2E Günlük Yöneticisi', false);

    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}
