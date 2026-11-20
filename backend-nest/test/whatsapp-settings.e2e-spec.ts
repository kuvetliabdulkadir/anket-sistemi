// Ayarlar → WhatsApp aç/kapa uçları (Faz 5 / 5.9c). Sözleşme: frontend/packages/api/src/settings.ts
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { ApiExceptionFilter } from '../src/common/http/api-exception.filter.js';
import { LoginRateLimitGuard } from '../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../src/modules/auth/lib/password.js';
import { cerez, kullaniciYaz } from './helpers/e2e.js';

const ADMIN = 'e2e-wa-admin@ozbag.local';
const YONETICI = 'e2e-wa-user@ozbag.local';
const PAROLA = 'E2eParola123';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let tenantId: string;
let ilkKayit: string;

const giris = async (email: string) =>
  cerez(
    await sunucu
      .post('/api/auth/login')
      .send({ email, password: PAROLA })
      .expect(200),
  );

beforeAll(async () => {
  const modul = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  app = modul.createNestApplication<NestExpressApplication>({
    logger: ['error'],
  });
  app.use(cookieParser());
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
  const c = await pool.connect();
  try {
    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E WA Ayar','e2e-wa-settings')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      )
    ).rows[0].id;
    await kullaniciYaz(c, tenantId, ozet, ADMIN, 'E2E WA Admini', true);
    await kullaniciYaz(c, tenantId, ozet, YONETICI, 'E2E WA Yönetici', false);
  } finally {
    c.release();
  }
  ilkKayit = (
    await pool.query('SELECT coalesce(max(id),0)::text AS id FROM audit.log')
  ).rows[0].id;
});

afterAll(async () => {
  await pool?.end();
  await app?.close();
});

beforeEach(async () => {
  hizSiniri.sifirla();
  await pool.query(
    `DELETE FROM sys.settings WHERE tenant_id = $1 AND key = 'whatsapp.enabled'`,
    [tenantId],
  );
});

describe('Ayarlar → WhatsApp', () => {
  it('oturumsuz 401, süper admin olmayan 403', async () => {
    await sunucu.get('/api/settings/whatsapp').expect(401);
    const o = await giris(YONETICI);
    await sunucu.get('/api/settings/whatsapp').set('Cookie', o).expect(403);
    await sunucu
      .put('/api/settings/whatsapp')
      .set('Cookie', o)
      .send({ enabled: true })
      .expect(403);
  });

  it('varsayılan kapalı; açınca okunur, sihirbaz özelliği açılır; denetime fark yazılır', async () => {
    const o = await giris(ADMIN);
    expect(
      (await sunucu.get('/api/settings/whatsapp').set('Cookie', o).expect(200))
        .body,
    ).toEqual({ enabled: false });
    expect(
      (
        await sunucu
          .put('/api/settings/whatsapp')
          .set('Cookie', o)
          .send({ enabled: true })
          .expect(200)
      ).body,
    ).toEqual({ enabled: true });
    expect(
      (await sunucu.get('/api/settings/whatsapp').set('Cookie', o)).body,
    ).toEqual({ enabled: true });
    const meta = (
      await sunucu.get('/api/waves/wizard').set('Cookie', o).expect(200)
    ).body;
    expect(meta.features.whatsapp).toBe(true);

    // Aynı değer tekrar: denetime yazılmaz
    await sunucu
      .put('/api/settings/whatsapp')
      .set('Cookie', o)
      .send({ enabled: true })
      .expect(200);
    const { rows } = await pool.query(
      `SELECT meta FROM audit.log WHERE tenant_id=$1 AND id > $2::bigint AND action='setting.whatsapp'`,
      [tenantId, ilkKayit],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].meta.diff).toEqual([
      { field: 'enabled', before: false, after: true },
    ]);
  });

  it('gövde kuralı: enabled boolean olmalı', async () => {
    const o = await giris(ADMIN);
    await sunucu
      .put('/api/settings/whatsapp')
      .set('Cookie', o)
      .send({ enabled: 'evet' })
      .expect(400);
  });
});
