// Süper yönetici 2FA şartı ve kod adımı kilidi, uçtan uca:
//   1. Süper yönetici uçları (ayarlar, yöneticiler…) 2FA kurmadan açılmaz (TOTP_REQUIRED).
//   2. Hesap kilitliyken kod adımı da durur (ACCOUNT_LOCKED); önceden yalnız parola adımı duruyordu.
//   3. Yeni girişte kullanıcının önceki "kod bekliyor" oturumu kapanır (çok oturumla kod denemesi olmasın).
// Takımın geri kalanı bu kuralı kapalı koşar (vitest.config.e2e.ts); burada açılır.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
process.env.SUPERADMIN_TOTP_ENFORCE = 'true';

import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { generateSync } from 'otplib';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../../../src/app.module.js';
import { ApiExceptionFilter } from '../../../src/common/http/api-exception.filter.js';
import { LoginRateLimitGuard } from '../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../src/modules/auth/lib/password.js';
import { cerez } from '../../helpers/e2e.js';

const ADMIN = 'e2e-super-totp@ozbag.local';
const PAROLA = 'E2eParola123';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let adminId: string;

const giris = async () => {
  const r = await sunucu
    .post('/api/auth/login')
    .send({ email: ADMIN, password: PAROLA })
    .expect(200);
  return { c: cerez(r), needsTotp: r.body.needsTotp as boolean | undefined };
};

/** 2FA kurar (çıkış yapar); sırrı döner. */
async function totpKur(): Promise<string> {
  const { c } = await giris();
  const k = await sunucu
    .post('/api/auth/totp/setup')
    .set('Cookie', c)
    .expect(200);
  const secret = k.body.secret as string;
  await sunucu
    .post('/api/auth/totp/confirm')
    .set('Cookie', c)
    .send({ code: generateSync({ secret }) })
    .expect(200);
  await pool.query(
    'UPDATE iam.user_totp SET last_step = NULL WHERE user_id = $1',
    [adminId],
  );
  await sunucu.post('/api/auth/logout').set('Cookie', c).expect(204);
  return secret;
}

beforeAll(async () => {
  const modul = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  app = modul.createNestApplication<NestExpressApplication>({ logger: false });
  app.use(cookieParser());
  // Saldırganı başka IP'den göstermek için; başlıksız istek yine 127.0.0.1
  app.set('trust proxy', 1);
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
  pool = new Pool({ connectionString: process.env.DATABASE_URL });

  const ozet = await hashPassword(PAROLA);
  const t = (
    await pool.query(
      `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Süper TOTP','e2e-super-totp')
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
    )
  ).rows[0].id;
  const v = await pool.query(
    'SELECT id FROM iam.users WHERE tenant_id=$1 AND lower(email)=lower($2)',
    [t, ADMIN],
  );
  adminId = v.rows[0]
    ? v.rows[0].id
    : (
        await pool.query(
          `INSERT INTO iam.users (tenant_id, name, email, password, is_super_admin) VALUES ($1,'Süper',$2,$3,true) RETURNING id`,
          [t, ADMIN, ozet],
        )
      ).rows[0].id;
});

beforeEach(async () => {
  hizSiniri.sifirla();
  await pool.query(
    `UPDATE iam.users SET password=$2, is_super_admin=true, status='active', deactivated_at=NULL,
            failed_login_count=0, locked_until=NULL, must_change_password=false WHERE id=$1`,
    [adminId, await hashPassword(PAROLA)],
  );
  await pool.query('DELETE FROM iam.totp_recovery_codes WHERE user_id = $1', [
    adminId,
  ]);
  await pool.query('DELETE FROM iam.user_totp WHERE user_id = $1', [adminId]);
  await pool.query(
    'UPDATE iam.sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
    [adminId],
  );
});

afterAll(async () => {
  await pool?.query('DELETE FROM iam.totp_recovery_codes WHERE user_id = $1', [
    adminId,
  ]);
  await pool?.query('DELETE FROM iam.user_totp WHERE user_id = $1', [adminId]);
  await pool?.end();
  await app?.close();
});

describe('süper yönetici ve kod adımı', () => {
  it('2FA kurmamış süper yönetici ayar ve davet uçlarına giremez; kurunca girer', async () => {
    const { c } = await giris();
    expect(
      (await sunucu.get('/api/settings/general').set('Cookie', c).expect(403))
        .body.code,
    ).toBe('TOTP_REQUIRED');
    expect(
      (
        await sunucu
          .post('/api/users/invite')
          .set('Cookie', c)
          .send({ name: 'Davetli Kişi', email: 'x-davet@ozbag.local' })
          .expect(403)
      ).body.code,
    ).toBe('TOTP_REQUIRED');
    // Entegrasyon ve otomasyon ayarları da aynı kurala bağlı (11 Aralık)
    for (const yol of [
      '/api/permissions/catalog',
      '/api/settings/api-keys',
      '/api/settings/event-source',
      '/api/settings/portal',
      '/api/settings/people-source',
      '/api/settings/auto-actions',
      '/api/settings/action-rules',
    ]) {
      expect(
        (await sunucu.get(yol).set('Cookie', c).expect(403)).body.code,
        yol,
      ).toBe('TOTP_REQUIRED');
    }
    const aktar = (cookie: string) =>
      sunucu
        .post('/api/settings/events/import')
        .set('Cookie', cookie)
        .send({ rows: [] });
    expect((await aktar(c).expect(403)).body.code).toBe('TOTP_REQUIRED');
    // Kurulum uçları açık kalır (yoksa kimse 2FA kuramazdı)
    await sunucu.post('/api/auth/totp/setup').set('Cookie', c).expect(200);

    const secret = await totpKur();
    const g = await giris();
    expect(g.needsTotp).toBe(true);
    await sunucu
      .post('/api/auth/totp')
      .set('Cookie', g.c)
      .send({ code: generateSync({ secret }) })
      .expect(200);
    await sunucu.get('/api/settings/general').set('Cookie', g.c).expect(200);
    await sunucu.get('/api/permissions/catalog').set('Cookie', g.c).expect(200);
    await aktar(g.c).expect(200);
  });

  it('API anahtarı oluştururken DTO dışındaki alanları reddeder', async () => {
    const secret = await totpKur();
    const { c } = await giris();
    await sunucu
      .post('/api/auth/totp')
      .set('Cookie', c)
      .send({ code: generateSync({ secret }) })
      .expect(200);
    const res = await sunucu
      .post('/api/settings/api-keys')
      .set('Cookie', c)
      .send({ name: 'Test', scopes: ['events:write'], extra: true })
      .expect(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
  });

  it("hesap kilitliyken doğru kod da kabul edilmez (girişini hiç tamamlamadığı IP'den)", async () => {
    const secret = await totpKur();
    const SALDIRGAN = '203.0.113.7';
    const g = cerez(
      await sunucu
        .post('/api/auth/login')
        .set('X-Forwarded-For', SALDIRGAN)
        .send({ email: ADMIN, password: PAROLA })
        .expect(200),
    );
    await pool.query(
      `UPDATE iam.users SET locked_until = now() + interval '15 minutes' WHERE id = $1`,
      [adminId],
    );
    const r = await sunucu
      .post('/api/auth/totp')
      .set('Cookie', g)
      .set('X-Forwarded-For', SALDIRGAN)
      .send({ code: generateSync({ secret }) })
      .expect(403);
    expect(r.body.code).toBe('ACCOUNT_LOCKED');
  });

  it('yeni giriş önceki "kod bekliyor" oturumunu kapatır', async () => {
    const secret = await totpKur();
    const ilk = await giris();
    const ikinci = await giris();
    // İlk bekleyen oturum artık geçersiz
    await sunucu
      .post('/api/auth/totp')
      .set('Cookie', ilk.c)
      .send({ code: generateSync({ secret }) })
      .expect(401);
    await sunucu
      .post('/api/auth/totp')
      .set('Cookie', ikinci.c)
      .send({ code: generateSync({ secret }) })
      .expect(200);
  });
});
