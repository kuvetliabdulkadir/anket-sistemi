// TOTP testlerinin ortak kurulumu: uygulama, veritabanı, kiracı ve iki kullanıcı.
// Her konu dosyası kendi anahtarıyla ortamiKur çağırır; kiracı ve e-postalar dosyaya özgüdür.
// APP_ENCRYPTION_KEY .env'de yoksa test kendi sabit anahtarını kullanır (yalnız test için).
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { ValidationPipe, Controller, Get, UseGuards } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { generateSync } from 'otplib';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { AppModule } from '../../../../src/app.module.js';
import { ApiExceptionFilter } from '../../../../src/common/http/api-exception.filter.js';
import { LoginRateLimitGuard } from '../../../../src/common/http/rate-limit.guard.js';
import { AuthModule } from '../../../../src/modules/auth/auth.module.js';
import {
  PermissionGuard,
  RequirePermission,
} from '../../../../src/modules/auth/guards/permission.guard.js';
import { SessionGuard } from '../../../../src/modules/auth/guards/session.guard.js';
import { hashPassword } from '../../../../src/modules/auth/lib/password.js';

export const PAROLA = 'E2eParola123';
export let ADMIN = '';
export let KULLANICI = '';
let anahtar = '';

/** Yalnız testte var olan uçlar: yetkinin TOTP'den sonra açıldığını göstermek için. */
@Controller('__totp')
class DenemeController {
  @Get('normal')
  @UseGuards(SessionGuard, PermissionGuard)
  @RequirePermission('report.view')
  normal(): { ok: boolean } {
    return { ok: true };
  }

  @Get('hassas')
  @UseGuards(SessionGuard, PermissionGuard)
  @RequirePermission('people.revealPhone')
  hassas(): { ok: boolean } {
    return { ok: true };
  }
}

export let app: NestExpressApplication;
export let pool: Pool;
export let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
export let adminId: string;
export let kullaniciId: string;

export function cerez(res: request.Response): string {
  const b = res.headers['set-cookie'];
  const dizi = Array.isArray(b) ? b : b ? [b] : [];
  const satir = dizi.find((c) => c.startsWith('anket_session='));
  if (!satir) throw new Error('Oturum çerezi yanıtta yok');
  return satir.split(';')[0]!;
}

export async function giris(
  email: string,
): Promise<{ c: string; needsTotp: boolean }> {
  const res = await sunucu
    .post('/api/auth/login')
    .send({ email, password: PAROLA })
    .expect(200);
  return { c: cerez(res), needsTotp: res.body.needsTotp };
}

/**
 * Kurulumu baştan sona yapar, secret ve kurtarma kodlarını döner.
 *
 * Onay, içinde bulunduğumuz 30 saniyelik zaman adımını HARCAR (tekrar koruması).
 * Gerçekte kullanıcı kurulumdan sonra bir süre geçtikten sonra giriş yapar; testte
 * beklemek yerine last_step sıfırlanıyor, yoksa hemen ardından üretilen aynı kod
 * doğru şekilde reddedilir. Tekrar korumasının kendisi ayrı testte sınanıyor.
 */
export async function totpKur(
  c: string,
): Promise<{ secret: string; recoveryCodes: string[] }> {
  const kurulum = await sunucu
    .post('/api/auth/totp/setup')
    .set('Cookie', c)
    .expect(200);
  const onay = await sunucu
    .post('/api/auth/totp/confirm')
    .set('Cookie', c)
    .send({ code: generateSync({ secret: kurulum.body.secret }) })
    .expect(200);
  await pool.query(
    'UPDATE iam.user_totp SET last_step = NULL WHERE confirmed_at IS NOT NULL AND user_id = ANY($1::bigint[])',
    [[adminId, kullaniciId]],
  );
  return {
    secret: kurulum.body.secret,
    recoveryCodes: onay.body.recoveryCodes,
  };
}

/** Konu dosyasının en üstünde çağrılır; kancaları kaydeder. */
export function ortamiKur(a: string): void {
  anahtar = a;
  ADMIN = `e2e-totp-${a}-admin@ozbag.local`;
  KULLANICI = `e2e-totp-${a}-user@ozbag.local`;
  beforeAll(async () => {
    const modul = await Test.createTestingModule({
      imports: [AppModule, AuthModule],
      controllers: [DenemeController],
    }).compile();

    app = modul.createNestApplication<NestExpressApplication>({
      logger: false,
    });
    app.use(cookieParser());
    // Saldırganı başka IP'den göstermek için (kilit testleri); başlıksız istek yine 127.0.0.1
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
    await veriKur();
  });

  afterAll(async () => {
    // TOTP kayıtlarını bırakmıyoruz: sonraki çalıştırmada giriş iki aşamalı olmasın.
    await temizle();
    await pool?.end();
    await app?.close();
  });

  beforeEach(async () => {
    hizSiniri.sifirla();
    await temizle();
    await pool.query(
      `UPDATE iam.users SET failed_login_count = 0, locked_until = NULL, must_change_password = false,
              status = 'active', deactivated_at = NULL WHERE id = ANY($1::bigint[])`,
      [[adminId, kullaniciId]],
    );
  });
}

async function temizle(): Promise<void> {
  await pool.query(
    'DELETE FROM iam.totp_recovery_codes WHERE user_id = ANY($1::bigint[])',
    [[adminId, kullaniciId]],
  );
  await pool.query(
    'DELETE FROM iam.user_totp WHERE user_id = ANY($1::bigint[])',
    [[adminId, kullaniciId]],
  );
}

async function veriKur(): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const t = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E TOTP', $1)
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [`e2e-totp-${anahtar}`],
      )
    ).rows[0].id;

    const { PERMISSION_CATALOG } =
      await import('../../../../src/common/security/permissions.js');
    for (const izin of PERMISSION_CATALOG) {
      await c.query(
        `INSERT INTO iam.permissions (name, module, is_sensitive) VALUES ($1,$2,$3)
         ON CONFLICT (name) DO UPDATE SET module = EXCLUDED.module, is_sensitive = EXCLUDED.is_sensitive`,
        [izin.code, izin.group, izin.sensitive],
      );
    }

    const kur = async (email: string, ad: string, superAdmin: boolean) => {
      const v = await c.query(
        'SELECT id FROM iam.users WHERE tenant_id=$1 AND lower(email)=lower($2)',
        [t, email],
      );
      if (v.rows[0]) {
        await c.query(
          `UPDATE iam.users SET name=$2, password=$3, is_super_admin=$4, status='active',
                  deactivated_at=NULL, failed_login_count=0, locked_until=NULL,
                  must_change_password=false WHERE id=$1`,
          [v.rows[0].id, ad, ozet, superAdmin],
        );
        return v.rows[0].id as string;
      }
      const r = await c.query(
        `INSERT INTO iam.users (tenant_id, name, email, password, is_super_admin)
         VALUES ($1,$2,$3,$4,$5) RETURNING id`,
        [t, ad, email, ozet, superAdmin],
      );
      return r.rows[0].id as string;
    };

    adminId = await kur(ADMIN, 'TOTP Yönetici', true);
    kullaniciId = await kur(KULLANICI, 'TOTP Kullanıcı', false);

    // Normal kullanıcıya hassas OLMAYAN tek izin: TOTP'yi kaldırabilmesi gerekiyor.
    const rol = (
      await c.query(
        `INSERT INTO iam.roles (tenant_id, name) VALUES ($1,'TOTP Rapor')
         ON CONFLICT (tenant_id, name) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [t],
      )
    ).rows[0].id;
    await c.query('DELETE FROM iam.role_permissions WHERE role_id=$1', [rol]);
    await c.query(
      `INSERT INTO iam.role_permissions (role_id, permission_id)
       SELECT $1, id FROM iam.permissions WHERE name = 'report.view'`,
      [rol],
    );
    await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [
      kullaniciId,
    ]);
    await c.query(
      `INSERT INTO iam.role_assignments (user_id, role_id, include_descendants, granted_by)
       VALUES ($1,$2,true,$3)`,
      [kullaniciId, rol, adminId],
    );

    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}
