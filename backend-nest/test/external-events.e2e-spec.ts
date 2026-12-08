// Şirket sisteminin (ÇİP) olay gönderdiği dış uç: POST /api/external/events (API anahtarıyla).
// tools/mock-company/mock.mjs send-events ile gönderilen senaryoların otomatik karşılığı:
// geçerli olay, aynı olayın tekrarı, hatalı/eksik satır, bilinmeyen bayi, geçersiz anahtar,
// kapsamı olmayan anahtar ve başka kurum. Kendi iki kiracısını ('e2e-ext-a', 'e2e-ext-b') kurar.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { randomBytes } from 'node:crypto';
import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Pool, type PoolClient } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { ApiExceptionFilter } from '../src/common/http/api-exception.filter.js';
import { LoginRateLimitGuard } from '../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../src/modules/auth/lib/password.js';
import { ozetle } from '../src/modules/external-api/api-keys.service.js';
import { kullaniciYaz } from './helpers/e2e.js';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let kurumA: string;
let kurumB: string;
/** A kurumunun events:write anahtarı, A'nın yalnız actions:read anahtarı, B'nin events:write anahtarı. */
let yazan: string;
let okuyan: string;
let anahtarB: string;

const bugun = () => new Date().toISOString().slice(0, 10);
/** Her çalıştırmada farklı numara: önceki çalıştırmanın olayları "tekrar" sayılmasın. */
const tel = () => `0555${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`;

async function kurum(c: PoolClient, ad: string, slug: string): Promise<string> {
  return (
    await c.query(
      `INSERT INTO sys.tenants (name, slug) VALUES ($1,$2)
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id::text AS id`,
      [ad, slug],
    )
  ).rows[0].id as string;
}

async function anahtar(c: PoolClient, tenant: string, sahip: string, kapsam: string[]): Promise<string> {
  const a = `ank_${randomBytes(32).toString('base64url')}`;
  await c.query(
    `INSERT INTO sys.api_keys (tenant_id, name, prefix, key_hash, scopes, created_by)
     VALUES ($1,'E2E dış olay',$2,$3,$4,$5)`,
    [tenant, a.slice(0, 8), ozetle(a), kapsam, sahip],
  );
  return a;
}

beforeAll(async () => {
  const modul = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = modul.createNestApplication<NestExpressApplication>({ logger: ['error'] });
  app.use(cookieParser());
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.useGlobalFilters(new ApiExceptionFilter());
  await app.init();
  sunucu = request(app.getHttpServer());
  modul.get(LoginRateLimitGuard, { strict: false }).sifirla();
  pool = new Pool({ connectionString: process.env.DATABASE_URL });

  const ozet = await hashPassword('E2eParola123');
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    kurumA = await kurum(c, 'E2E Dış Olay A', 'e2e-ext-a');
    kurumB = await kurum(c, 'E2E Dış Olay B', 'e2e-ext-b');
    const adminA = await kullaniciYaz(c, kurumA, ozet, 'e2e-ext-a@ozbag.local', 'Dış A', true);
    const adminB = await kullaniciYaz(c, kurumB, ozet, 'e2e-ext-b@ozbag.local', 'Dış B', true);
    await c.query('DELETE FROM sys.api_keys WHERE tenant_id = ANY($1::bigint[])', [[kurumA, kurumB]]);
    yazan = await anahtar(c, kurumA, adminA, ['events:write']);
    okuyan = await anahtar(c, kurumA, adminA, ['actions:read']);
    anahtarB = await anahtar(c, kurumB, adminB, ['events:write']);
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
});

afterAll(async () => {
  await pool?.end();
  await app?.close();
});

beforeEach(() => app.get(LoginRateLimitGuard, { strict: false }).sifirla());

const gonder = (a: string, rows: unknown[]) =>
  sunucu
    .post('/api/external/events')
    .set('Authorization', `Bearer ${a}`)
    .send({ eventType: 'sale_completed', rows });

const olaySayisi = async (tenant: string, telefonSon4: string) =>
  Number(
    (
      await pool.query(
        `SELECT count(*) AS n FROM dist.automation_events WHERE tenant_id = $1 AND phone_last4 = $2`,
        [tenant, telefonSon4],
      )
    ).rows[0].n,
  );

describe('dış olay ucu (POST /api/external/events)', () => {
  it('geçerli olay kabul edilir ve anahtarın kurumuna yazılır', async () => {
    const t = tel();
    const r = (await gonder(yazan, [{ phone: t, name: 'Ayşe Müşteri', dealer: '', date: bugun() }]).expect(200)).body;
    expect(r.accepted).toBe(1);
    expect(r.skipped).toEqual([]);
    expect(await olaySayisi(kurumA, t.slice(-4))).toBeGreaterThanOrEqual(1);
    expect(await olaySayisi(kurumB, t.slice(-4))).toBe(0);
  });

  it('aynı olay ikinci kez gelirse tekrar sayılır, yeniden işlenmez', async () => {
    const satir = { phone: tel(), name: 'Tekrar Müşteri', dealer: '', date: bugun() };
    expect((await gonder(yazan, [satir]).expect(200)).body.accepted).toBe(1);
    const ikinci = (await gonder(yazan, [satir]).expect(200)).body;
    expect(ikinci.accepted).toBe(0);
    expect(ikinci.skipped).toEqual([{ row: 2, reason: 'duplicate' }]);
  });

  it('eksik/hatalı satır ve bilinmeyen bayi sebebiyle atlanır, temiz satır yazılır', async () => {
    const r = (
      await gonder(yazan, [
        { phone: 'abc', name: 'Telefonsuz', dealer: '', date: bugun() },
        { phone: tel(), name: 'Tarihi Bozuk', dealer: '', date: 'dün' },
        { phone: tel(), name: 'Bayisi Yok', dealer: 'Olmayan Bayi', date: bugun() },
        { phone: tel(), name: 'Temiz', dealer: '', date: bugun() },
      ]).expect(200)
    ).body;
    expect(r.accepted).toBe(1);
    expect(r.skipped).toEqual([
      { row: 2, reason: 'no_phone' },
      { row: 3, reason: 'bad_date' },
      { row: 4, reason: 'unknown_dealer' },
    ]);
  });

  it('nesne olmayan satır 400 alır (500 değil)', async () => {
    await gonder(yazan, [null]).expect(400);
  });

  it('anahtarsız, bozuk ya da uydurma anahtar 401', async () => {
    await sunucu.post('/api/external/events').send({ rows: [] }).expect(401);
    await sunucu.post('/api/external/events').set('Authorization', 'Bearer bozuk').send({ rows: [] }).expect(401);
    const uydurma = `ank_${randomBytes(32).toString('base64url')}`;
    await gonder(uydurma, []).expect(401);
  });

  it('events:write kapsamı olmayan anahtar 403', async () => {
    await gonder(okuyan, []).expect(403);
  });

  it('B kurumunun anahtarıyla gönderilen olay yalnız B kurumuna yazılır', async () => {
    const t = tel();
    expect((await gonder(anahtarB, [{ phone: t, name: 'B Müşteri', dealer: '', date: bugun() }]).expect(200)).body.accepted).toBe(1);
    expect(await olaySayisi(kurumB, t.slice(-4))).toBeGreaterThanOrEqual(1);
    expect(await olaySayisi(kurumA, t.slice(-4))).toBe(0);
  });
});
