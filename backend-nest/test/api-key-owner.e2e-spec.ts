// Dış API anahtarının sahibi denetimi (güvenlik incelemesi O3). Anahtar, açan kullanıcı adına
// süper yönetici olarak çalışır; bu yüzden her istekte o kullanıcı hâlâ aynı kurumda aktif
// süper yönetici olmalı. Pasife alma ve adminliğin düşmesi anahtarları KALICI iptal eder.
//
// Kendi kiracısını ('e2e-api-key-owner') kurar. Kullanıcılar ve denetim kayıtları silinmez.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { randomBytes } from 'node:crypto';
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
import { ozetle } from '../src/modules/external-api/api-keys.service.js';
import { cerez, kullaniciYaz } from './helpers/e2e.js';

const ADMIN = 'e2e-apikey-admin@ozbag.local';
/** Anahtarı açan süper yönetici. */
const SAHIP = 'e2e-apikey-owner@ozbag.local';
const BASKA = 'e2e-apikey-other@ozbag.local';
const PAROLA = 'E2eParola123';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let tenantId: string;
let digerTenantId: string;
let adminId: string;
let sahipId: string;
let baskaId: string;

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
  await veriKur();
});

afterAll(async () => {
  await pool?.end();
  await app?.close();
});

beforeEach(async () => {
  hizSiniri.sifirla();
  // Her test sahibi aktif süper yönetici olarak, anahtarsız başlar.
  await pool.query(
    'DELETE FROM sys.api_keys WHERE tenant_id = ANY($1::bigint[])',
    [[tenantId, digerTenantId]],
  );
  await pool.query(
    `UPDATE iam.users SET status = 'active', deactivated_at = NULL, is_super_admin = true WHERE id = ANY($1::bigint[])`,
    [[adminId, sahipId]],
  );
  await pool.query('DELETE FROM iam.role_assignments WHERE user_id = $1', [
    sahipId,
  ]);
  await pool.query('DELETE FROM iam.special_grants WHERE user_id = $1', [
    sahipId,
  ]);
});

async function veriKur(): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const kurum = async (ad: string, slug: string) =>
      (
        await c.query(
          `INSERT INTO sys.tenants (name, slug) VALUES ($1,$2)
           ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id::text AS id`,
          [ad, slug],
        )
      ).rows[0].id as string;
    tenantId = await kurum('E2E API Anahtarı', 'e2e-api-key-owner');
    digerTenantId = await kurum('E2E API Anahtarı Diğer', 'e2e-api-key-other');

    const { PERMISSION_CATALOG } =
      await import('../src/common/security/permissions.js');
    for (const izin of PERMISSION_CATALOG) {
      await c.query(
        `INSERT INTO iam.permissions (name, module, is_sensitive) VALUES ($1,$2,$3)
         ON CONFLICT (name) DO UPDATE SET module = EXCLUDED.module, is_sensitive = EXCLUDED.is_sensitive`,
        [izin.code, izin.group, izin.sensitive],
      );
    }

    adminId = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      ADMIN,
      'E2E Anahtar Admini',
      true,
    );
    sahipId = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      SAHIP,
      'E2E Anahtar Sahibi',
      true,
    );
    baskaId = await kullaniciYaz(
      c,
      digerTenantId,
      ozet,
      BASKA,
      'E2E Başka Kurum Admini',
      true,
    );
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

/** Anahtarı doğrudan yazar (Ayarlar ucu ayrıca sınanıyor); düz anahtarı döndürür. */
async function anahtarYaz(olusturan = sahipId): Promise<string> {
  const anahtar = `ank_${randomBytes(32).toString('base64url')}`;
  await pool.query(
    `INSERT INTO sys.api_keys (tenant_id, name, prefix, key_hash, scopes, created_by)
     VALUES ($1,'E2E','${anahtar.slice(0, 8)}',$2,ARRAY['actions:read'],$3)`,
    [tenantId, ozetle(anahtar), olusturan],
  );
  return anahtar;
}

const dene = (anahtar: string) =>
  sunucu.get('/api/external/actions').set('Authorization', `Bearer ${anahtar}`);

async function giris(email: string): Promise<string> {
  const res = await sunucu
    .post('/api/auth/login')
    .send({ email, password: PAROLA })
    .expect(200);
  return cerez(res);
}

async function iptalliSayisi(): Promise<number> {
  const r = await pool.query<{ n: number }>(
    'SELECT count(*)::int AS n FROM sys.api_keys WHERE created_by = $1 AND revoked_at IS NOT NULL',
    [sahipId],
  );
  return r.rows[0].n;
}

describe('anahtar sahibi her istekte denetlenir', () => {
  it('sahibi aktif süper yönetici: 200', async () => {
    await dene(await anahtarYaz()).expect(200);
  });

  it('iptal edilmiş anahtar: 401', async () => {
    const a = await anahtarYaz();
    await pool.query(
      'UPDATE sys.api_keys SET revoked_at = now() WHERE created_by = $1',
      [sahipId],
    );
    expect((await dene(a).expect(401)).body.code).toBe('UNAUTHORIZED');
  });

  it('sahibi pasif (anahtar iptal edilmemiş olsa bile): 401', async () => {
    const a = await anahtarYaz();
    await pool.query(
      `UPDATE iam.users SET status = 'passive', deactivated_at = now() WHERE id = $1`,
      [sahipId],
    );
    expect((await dene(a).expect(401)).body.code).toBe('UNAUTHORIZED');
  });

  it('sahibi artık süper yönetici değil (anahtar iptal edilmemiş olsa bile): 401', async () => {
    const a = await anahtarYaz();
    await pool.query(
      'UPDATE iam.users SET is_super_admin = false WHERE id = $1',
      [sahipId],
    );
    expect((await dene(a).expect(401)).body.code).toBe('UNAUTHORIZED');
  });

  it('sahibi başka kurumun kullanıcısı: 401', async () => {
    const a = await anahtarYaz(baskaId);
    expect((await dene(a).expect(401)).body.code).toBe('UNAUTHORIZED');
  });

  it('sahibi verisi temizlenmiş (iam.purge_user) kullanıcı: 401', async () => {
    // Temizleme geri alınamaz: her çalıştırmada tek kullanımlık kullanıcı açılır.
    const ozet = await hashPassword(PAROLA);
    const c = await pool.connect();
    let silinecekId: string;
    try {
      silinecekId = await kullaniciYaz(
        c,
        tenantId,
        ozet,
        `e2e-apikey-purge-${Date.now()}@ozbag.local`,
        'E2E Temizlenecek',
        true,
      );
    } finally {
      c.release();
    }
    const a = await anahtarYaz(silinecekId);
    await dene(a).expect(200);

    await pool.query(
      `UPDATE iam.users SET status = 'passive', deactivated_at = now() WHERE id = $1`,
      [silinecekId],
    );
    await pool.query('SELECT iam.purge_user($1)', [silinecekId]);
    // Temizlenmiş kaydın kurumu ve anahtarı yerinde; yine de anahtar çalışmaz.
    const k = await pool.query(
      'SELECT revoked_at FROM sys.api_keys WHERE created_by = $1',
      [silinecekId],
    );
    expect(k.rows[0].revoked_at).toBeNull();
    expect((await dene(a).expect(401)).body.code).toBe('UNAUTHORIZED');
  });

  it('sahibi geri gelince iptal edilmemiş anahtar yeniden çalışır (yalnız denetim, iptal yok)', async () => {
    const a = await anahtarYaz();
    await pool.query(
      'UPDATE iam.users SET is_super_admin = false WHERE id = $1',
      [sahipId],
    );
    await dene(a).expect(401);
    await pool.query(
      'UPDATE iam.users SET is_super_admin = true WHERE id = $1',
      [sahipId],
    );
    await dene(a).expect(200);
  });
});

describe('yönetici ekranından yetki düşünce anahtarlar kalıcı iptal', () => {
  it('pasife alma iptal eder; yeniden aktif etmek anahtarı geri getirmez', async () => {
    const a = await anahtarYaz();
    await anahtarYaz();
    const oturum = await giris(ADMIN);

    await sunucu
      .post(`/api/managers/${sahipId}/deactivate`)
      .set('Cookie', oturum)
      .send({})
      .expect(204);
    expect(await iptalliSayisi()).toBe(2);
    const kayit = await pool.query<{ meta: Record<string, unknown> | null }>(
      `SELECT meta FROM audit.log WHERE tenant_id = $1 AND action = 'manager.deactivate' ORDER BY id DESC LIMIT 1`,
      [tenantId],
    );
    expect(kayit.rows[0].meta).toMatchObject({ apiKeysRevoked: 2 });

    await sunucu
      .post(`/api/managers/${sahipId}/reactivate`)
      .set('Cookie', oturum)
      .expect(204);
    await dene(a).expect(401);
  });

  it('adminliği kaldırma iptal eder; yeniden admin yapmak anahtarı geri getirmez', async () => {
    const a = await anahtarYaz();
    const oturum = await giris(ADMIN);
    const paket = (
      await pool.query(
        `INSERT INTO iam.roles (tenant_id, name, description, is_system)
         VALUES ($1,'E2E Anahtar Paketi','-',false) RETURNING id::text AS id`,
        [tenantId],
      )
    ).rows[0].id as string;
    await pool.query(
      `INSERT INTO iam.role_permissions (role_id, permission_id) SELECT $1, id FROM iam.permissions WHERE name = 'report.view'`,
      [paket],
    );

    const yaz = async (isAdmin: boolean) => {
      const surum = (
        await sunucu
          .get(`/api/managers/${sahipId}`)
          .set('Cookie', oturum)
          .expect(200)
      ).body.version;
      await sunucu
        .put(`/api/managers/${sahipId}`)
        .set('Cookie', oturum)
        .send({
          parentId: null,
          isAdmin,
          packageId: isAdmin ? null : paket,
          extra: [],
          removed: [],
          sensitiveUntil: {},
          scope: { unitIds: [], types: [] },
          version: surum,
        })
        .expect(200);
    };

    try {
      // Adminliği kalan kayıt güncellemesi anahtara dokunmaz.
      await yaz(true);
      await dene(a).expect(200);

      await yaz(false);
      expect(await iptalliSayisi()).toBe(1);
      await yaz(true);
      await dene(a).expect(401);
    } finally {
      await pool.query('DELETE FROM iam.role_assignments WHERE role_id = $1', [
        paket,
      ]);
      await pool.query('DELETE FROM iam.role_permissions WHERE role_id = $1', [
        paket,
      ]);
      await pool.query('DELETE FROM iam.roles WHERE id = $1', [paket]);
    }
  });
});
