// Step-up uçtan uca: gerçek uygulama, gerçek veritabanı.
// Hassas uca girmek için son 5 dakikada TOTP doğrulaması şart.
//
// Not: step-up'ın takılacağı gerçek uçlar (people/:id/reveal-phone, ham yorum) henüz
// yazılmadı; guard burada teste ait bir uçla doğrulanıyor.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { ValidationPipe, Controller, Get, UseGuards } from '@nestjs/common';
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
import { AuthModule } from '../../../src/modules/auth/auth.module.js';
import {
  PermissionGuard,
  RequirePermission,
} from '../../../src/modules/auth/guards/permission.guard.js';
import { SessionGuard } from '../../../src/modules/auth/guards/session.guard.js';
import {
  RequireStepUp,
  StepUpGuard,
} from '../../../src/modules/auth/guards/stepup.guard.js';
import { hashPassword } from '../../../src/modules/auth/lib/password.js';

const ADMIN = 'e2e-stepup-admin@ozbag.local';
const PAROLA = 'E2eParola123';

/** Teste ait uçlar: "hassas veriyi aç" deseninin örneği. */
@Controller('__stepup')
class DenemeController {
  /** Step-up isteyen hassas uç (gerçekte people/:id/reveal-phone böyle olacak). */
  @Get('telefon')
  @UseGuards(SessionGuard, PermissionGuard, StepUpGuard)
  @RequirePermission('people.revealPhone')
  @RequireStepUp()
  telefon(): { phone: string } {
    return { phone: '+90 5XX XXX XX XX' };
  }

  /** Step-up istemeyen sıradan uç: karşılaştırma için. */
  @Get('rapor')
  @UseGuards(SessionGuard, PermissionGuard, StepUpGuard)
  @RequirePermission('report.view')
  rapor(): { ok: boolean } {
    return { ok: true };
  }
}

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let adminId: string;

function cerez(res: request.Response): string {
  const b = res.headers['set-cookie'];
  const dizi = Array.isArray(b) ? b : b ? [b] : [];
  const satir = dizi.find((c) => c.startsWith('anket_session='));
  if (!satir) throw new Error('Oturum çerezi yanıtta yok');
  return satir.split(';')[0]!;
}

/** TOTP'yi kurar, çıkıp yeniden girer ve kodla girişi tamamlar: tam yetkili oturum. */
async function totpliGiris(): Promise<{ c: string; secret: string }> {
  const ilk = await sunucu
    .post('/api/auth/login')
    .send({ email: ADMIN, password: PAROLA })
    .expect(200);
  const c0 = cerez(ilk);

  const kurulum = await sunucu
    .post('/api/auth/totp/setup')
    .set('Cookie', c0)
    .expect(200);
  const secret = kurulum.body.secret as string;
  await sunucu
    .post('/api/auth/totp/confirm')
    .set('Cookie', c0)
    .send({ code: generateSync({ secret }) })
    .expect(200);
  // Onay o 30 saniyelik adımı harcar; testte beklemek yerine sıfırlanıyor.
  await pool.query(
    'UPDATE iam.user_totp SET last_step = NULL WHERE user_id = $1',
    [adminId],
  );
  await sunucu.post('/api/auth/logout').set('Cookie', c0).expect(204);

  const ikinci = await sunucu
    .post('/api/auth/login')
    .send({ email: ADMIN, password: PAROLA })
    .expect(200);
  expect(ikinci.body.needsTotp).toBe(true);
  const c = cerez(ikinci);
  await sunucu
    .post('/api/auth/totp')
    .set('Cookie', c)
    .send({ code: generateSync({ secret }) })
    .expect(200);
  return { c, secret };
}

/** Oturumun step-up zamanını geriye çeker: süre dolmuş gibi olur. */
async function stepupEskit(c: string, dakika = 10): Promise<void> {
  const id = c.split('=')[1];
  await pool.query(
    `UPDATE iam.sessions SET stepup_at = now() - ($2 || ' minutes')::interval WHERE id = $1`,
    [id, dakika],
  );
}

beforeAll(async () => {
  const modul = await Test.createTestingModule({
    imports: [AppModule, AuthModule],
    controllers: [DenemeController],
  }).compile();

  app = modul.createNestApplication<NestExpressApplication>({ logger: false });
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
  await totpSil();
  await pool?.end();
  await app?.close();
});

beforeEach(async () => {
  hizSiniri.sifirla();
  await totpSil();
});

async function totpSil(): Promise<void> {
  await pool.query('DELETE FROM iam.totp_recovery_codes WHERE user_id = $1', [
    adminId,
  ]);
  await pool.query('DELETE FROM iam.user_totp WHERE user_id = $1', [adminId]);
}

async function veriKur(): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const t = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E StepUp','e2e-stepup')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      )
    ).rows[0].id;

    const { PERMISSION_CATALOG } =
      await import('../../../src/common/security/permissions.js');
    for (const izin of PERMISSION_CATALOG) {
      await c.query(
        `INSERT INTO iam.permissions (name, module, is_sensitive) VALUES ($1,$2,$3)
         ON CONFLICT (name) DO UPDATE SET module = EXCLUDED.module, is_sensitive = EXCLUDED.is_sensitive`,
        [izin.code, izin.group, izin.sensitive],
      );
    }

    const v = await c.query(
      'SELECT id FROM iam.users WHERE tenant_id=$1 AND lower(email)=lower($2)',
      [t, ADMIN],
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
           VALUES ($1,'StepUp Yönetici',$2,$3,true) RETURNING id`,
          [t, ADMIN, ozet],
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

describe('step-up gereken uç', () => {
  it('girişte kod doğrulandığı için ilk 5 dakika açık', async () => {
    const { c } = await totpliGiris();
    // POST /auth/totp girişi tamamlarken stepup_at'i de tazeliyor.
    await sunucu.get('/api/__stepup/telefon').set('Cookie', c).expect(200);
  });

  it('doğrulama eskidiyse STEPUP_REQUIRED', async () => {
    const { c } = await totpliGiris();
    await stepupEskit(c);
    const res = await sunucu
      .get('/api/__stepup/telefon')
      .set('Cookie', c)
      .expect(403);
    expect(res.body).toMatchObject({
      code: 'STEPUP_REQUIRED',
      fields: { windowSeconds: '300' },
    });
  });

  it('step-up yapıldıktan sonra uç yeniden açılır', async () => {
    const { c, secret } = await totpliGiris();
    await stepupEskit(c);
    await sunucu.get('/api/__stepup/telefon').set('Cookie', c).expect(403);

    // Aynı kod ikinci kez geçmeyeceği için zaman adımı sıfırlanıyor (testte beklemek yerine).
    await pool.query(
      'UPDATE iam.user_totp SET last_step = NULL WHERE user_id = $1',
      [adminId],
    );
    await sunucu
      .post('/api/auth/totp/stepup')
      .set('Cookie', c)
      .send({ code: generateSync({ secret }), reason: 'Müşteri geri arama' })
      .expect(204);

    await sunucu.get('/api/__stepup/telefon').set('Cookie', c).expect(200);
  });

  it('step-up istemeyen uç doğrulama eskidiğinde de açık kalır', async () => {
    const { c } = await totpliGiris();
    await stepupEskit(c);
    await sunucu.get('/api/__stepup/rapor').set('Cookie', c).expect(200);
  });

  it('yanlış kodla step-up olmaz, uç kapalı kalır', async () => {
    const { c } = await totpliGiris();
    await stepupEskit(c);
    const res = await sunucu
      .post('/api/auth/totp/stepup')
      .set('Cookie', c)
      .send({ code: '000000' })
      .expect(401);
    expect(res.body.code).toBe('TOTP_INVALID');
    await sunucu.get('/api/__stepup/telefon').set('Cookie', c).expect(403);
  });

  it('TOTP kurulu olmayan kullanıcıda TOTP_REQUIRED (izin kontrolünde yakalanır)', async () => {
    const res = await sunucu
      .post('/api/auth/login')
      .send({ email: ADMIN, password: PAROLA })
      .expect(200);
    const c = cerez(res);
    const hata = await sunucu
      .get('/api/__stepup/telefon')
      .set('Cookie', c)
      .expect(403);
    expect(hata.body.code).toBe('TOTP_REQUIRED');
  });

  it('oturumsuz istek 401 alır (önce kimlik)', async () => {
    await sunucu.get('/api/__stepup/telefon').expect(401);
  });

  it('tek oturum: ikinci giriş 2FA ile tamamlanınca ilk oturum kapanır', async () => {
    const { c, secret } = await totpliGiris();

    // İkinci giriş: aynı kullanıcı, başka cihaz gibi. Parola doğru ama kod henüz girilmedi.
    const ikinci = await sunucu
      .post('/api/auth/login')
      .send({ email: ADMIN, password: PAROLA })
      .expect(200);
    const c2 = cerez(ikinci);
    // Kod girilene kadar ilk oturum YAŞAR: yalnız parolayı bilen biri asıl kullanıcıyı atamaz.
    await sunucu.get('/api/__stepup/telefon').set('Cookie', c).expect(200);

    await pool.query(
      'UPDATE iam.user_totp SET last_step = NULL WHERE user_id = $1',
      [adminId],
    );
    await sunucu
      .post('/api/auth/totp')
      .set('Cookie', c2)
      .send({ code: generateSync({ secret }) })
      .expect(200);

    // Giriş tamamlandı: eski oturum kapandı, yenisi çalışıyor.
    const eski = await sunucu
      .get('/api/__stepup/telefon')
      .set('Cookie', c)
      .expect(401);
    expect(eski.body.code).toBe('UNAUTHENTICATED');
    await sunucu.get('/api/__stepup/telefon').set('Cookie', c2).expect(200);
  });
});

describe('denetim kaydı', () => {
  it('step-up gerekçesiyle birlikte yazılır', async () => {
    const { c, secret } = await totpliGiris();
    await stepupEskit(c);
    await pool.query(
      'UPDATE iam.user_totp SET last_step = NULL WHERE user_id = $1',
      [adminId],
    );
    await sunucu
      .post('/api/auth/totp/stepup')
      .set('Cookie', c)
      .send({
        code: generateSync({ secret }),
        reason: 'Şikayet kaydı için arama',
      })
      .expect(204);

    const satir = await pool.query<{
      action: string;
      meta: { reason?: string } | null;
    }>(
      "SELECT action, meta FROM audit.log WHERE actor_id = $1 AND action = 'auth.stepup' ORDER BY id DESC LIMIT 1",
      [adminId],
    );
    expect(satir.rows[0]!.meta?.reason).toBe('Şikayet kaydı için arama');
  });
});
