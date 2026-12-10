// TOTP uçtan uca: gerçek uygulama, gerçek veritabanı, gerçek kodlar.
// Kurulum → onay → iki aşamalı giriş → tekrar koruması → kurtarma kodu → kaldırma.
//
// Çalıştırma: npm run test:e2e
// APP_ENCRYPTION_KEY .env'de yoksa test kendi sabit anahtarını kullanır (yalnız test için).
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { createHash } from 'node:crypto';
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
import { PermissionGuard, RequirePermission } from '../../../src/modules/auth/guards/permission.guard.js';
import { SessionGuard } from '../../../src/modules/auth/guards/session.guard.js';
import { hashPassword } from '../../../src/modules/auth/lib/password.js';
import { TotpRepository } from '../../../src/modules/auth/repositories/totp.repository.js';

const ADMIN = 'e2e-totp-admin@ozbag.local';
const KULLANICI = 'e2e-totp-user@ozbag.local';
const PAROLA = 'E2eParola123';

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

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let adminId: string;
let kullaniciId: string;

function cerez(res: request.Response): string {
  const b = res.headers['set-cookie'];
  const dizi = Array.isArray(b) ? b : b ? [b] : [];
  const satir = dizi.find((c) => c.startsWith('anket_session='));
  if (!satir) throw new Error('Oturum çerezi yanıtta yok');
  return satir.split(';')[0]!;
}

async function giris(email: string): Promise<{ c: string; needsTotp: boolean }> {
  const res = await sunucu.post('/api/auth/login').send({ email, password: PAROLA }).expect(200);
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
async function totpKur(c: string): Promise<{ secret: string; recoveryCodes: string[] }> {
  const kurulum = await sunucu.post('/api/auth/totp/setup').set('Cookie', c).expect(200);
  const onay = await sunucu
    .post('/api/auth/totp/confirm')
    .set('Cookie', c)
    .send({ code: generateSync({ secret: kurulum.body.secret }) })
    .expect(200);
  await pool.query('UPDATE iam.user_totp SET last_step = NULL WHERE confirmed_at IS NOT NULL');
  return { secret: kurulum.body.secret, recoveryCodes: onay.body.recoveryCodes };
}

beforeAll(async () => {
  const modul = await Test.createTestingModule({
    imports: [AppModule, AuthModule],
    controllers: [DenemeController],
  }).compile();

  app = modul.createNestApplication<NestExpressApplication>({ logger: false });
  app.use(cookieParser());
  // Saldırganı başka IP'den göstermek için (kilit testleri); başlıksız istek yine 127.0.0.1
  app.set('trust proxy', 1);
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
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

async function temizle(): Promise<void> {
  await pool.query('DELETE FROM iam.totp_recovery_codes WHERE user_id = ANY($1::bigint[])', [
    [adminId, kullaniciId],
  ]);
  await pool.query('DELETE FROM iam.user_totp WHERE user_id = ANY($1::bigint[])', [[adminId, kullaniciId]]);
}

async function veriKur(): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const t = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E TOTP','e2e-totp')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      )
    ).rows[0].id;

    const { PERMISSION_CATALOG } = await import('../../../src/common/security/permissions.js');
    for (const izin of PERMISSION_CATALOG) {
      await c.query(
        `INSERT INTO iam.permissions (name, module, is_sensitive) VALUES ($1,$2,$3)
         ON CONFLICT (name) DO UPDATE SET module = EXCLUDED.module, is_sensitive = EXCLUDED.is_sensitive`,
        [izin.code, izin.group, izin.sensitive],
      );
    }

    const kur = async (email: string, ad: string, superAdmin: boolean) => {
      const v = await c.query('SELECT id FROM iam.users WHERE tenant_id=$1 AND lower(email)=lower($2)', [t, email]);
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
    await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [kullaniciId]);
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

describe('TOTP kurulumu', () => {
  it('setup QR ve secret döner, kurulum henüz onaylı değil', async () => {
    const { c } = await giris(ADMIN);
    const res = await sunucu.post('/api/auth/totp/setup').set('Cookie', c).expect(200);
    expect(res.body.qrDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(res.body.secret).toMatch(/^[A-Z2-7]{16,}$/);

    // Onaylanmadığı için /api/me hâlâ "kurulu değil" diyor.
    const me = await sunucu.get('/api/me').set('Cookie', c).expect(200);
    expect(me.body.totpEnabled).toBe(false);
  });

  it('setup olmadan confirm çağrılamaz', async () => {
    const { c } = await giris(ADMIN);
    const res = await sunucu
      .post('/api/auth/totp/confirm')
      .set('Cookie', c)
      .send({ code: '123456' })
      .expect(400);
    expect(res.body.code).toBe('TOTP_NOT_STARTED');
  });

  it('yanlış kodla onaylanmaz', async () => {
    const { c } = await giris(ADMIN);
    await sunucu.post('/api/auth/totp/setup').set('Cookie', c).expect(200);
    const res = await sunucu
      .post('/api/auth/totp/confirm')
      .set('Cookie', c)
      .send({ code: '000000' })
      .expect(400);
    expect(res.body.code).toBe('TOTP_INVALID');
  });

  it('doğru kodla onaylanır ve 8 kurtarma kodu döner', async () => {
    const { c } = await giris(ADMIN);
    const { recoveryCodes } = await totpKur(c);
    expect(recoveryCodes).toHaveLength(8);
    for (const k of recoveryCodes) expect(k).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);

    // O9: saklanan özet anahtarlı; düz sha256 ile eşleşmez (veritabanı sızarsa denenemez)
    const { rows } = await pool.query(
      `SELECT encode(code_hash, 'hex') AS h FROM iam.totp_recovery_codes rc
         JOIN iam.users u ON u.id = rc.user_id WHERE lower(u.email) = lower($1)`,
      [ADMIN],
    );
    expect(rows).toHaveLength(8);
    const duzler = recoveryCodes.map((k) => createHash('sha256').update(k, 'utf8').digest('hex'));
    for (const r of rows) expect(duzler).not.toContain(r.h);

    const me = await sunucu.get('/api/me').set('Cookie', c).expect(200);
    expect(me.body.totpEnabled).toBe(true);
    // Hassas izinleri var ama artık 2FA kurulu: zorunluluk kalktı.
    expect(me.body.totpRequired).toBe(false);
  });

  it('zaten kurulu TOTP ikinci kez onaylanamaz', async () => {
    const { c } = await giris(ADMIN);
    const { secret } = await totpKur(c);
    const res = await sunucu
      .post('/api/auth/totp/confirm')
      .set('Cookie', c)
      .send({ code: generateSync({ secret }) })
      .expect(409);
    expect(res.body.code).toBe('TOTP_ALREADY_ENABLED');
  });

  it('secret veritabanında şifreli durur (düz metin yok)', async () => {
    const { c } = await giris(ADMIN);
    const { secret } = await totpKur(c);
    const satir = await pool.query<{ secret_enc: Buffer }>(
      'SELECT secret_enc FROM iam.user_totp WHERE user_id = $1',
      [adminId],
    );
    const saklanan = satir.rows[0]!.secret_enc;
    expect(saklanan.toString('utf8')).not.toContain(secret);
    expect(saklanan.toString('base64')).not.toContain(secret);
  });
});

describe('iki aşamalı giriş', () => {
  it('TOTP kuruluyken giriş needsTotp döner ve oturum yetkili değildir', async () => {
    const ilk = await giris(ADMIN);
    const { secret } = await totpKur(ilk.c);
    await sunucu.post('/api/auth/logout').set('Cookie', ilk.c).expect(204);

    const ikinci = await giris(ADMIN);
    expect(ikinci.needsTotp).toBe(true);

    // /api/me açık (ekran yönlendirme yapsın) ama durumu söylüyor.
    const me = await sunucu.get('/api/me').set('Cookie', ikinci.c).expect(200);
    expect(me.body.needsTotp).toBe(true);

    // Başka hiçbir uca girilemez.
    const engel = await sunucu.get('/api/__totp/normal').set('Cookie', ikinci.c).expect(403);
    expect(engel.body.code).toBe('TOTP_PENDING');

    // Yanlış kod reddedilir.
    const yanlis = await sunucu
      .post('/api/auth/totp')
      .set('Cookie', ikinci.c)
      .send({ code: '000000' })
      .expect(401);
    expect(yanlis.body.code).toBe('TOTP_INVALID');

    // Doğru kod girişi tamamlar.
    const dogru = await sunucu
      .post('/api/auth/totp')
      .set('Cookie', ikinci.c)
      .send({ code: generateSync({ secret }) })
      .expect(200);
    expect(dogru.body.usedRecoveryCode).toBe(false);
    expect(dogru.body.remainingRecoveryCodes).toBe(8);

    await sunucu.get('/api/__totp/normal').set('Cookie', ikinci.c).expect(200);
    const sonMe = await sunucu.get('/api/me').set('Cookie', ikinci.c).expect(200);
    expect(sonMe.body.needsTotp).toBe(false);
  });

  it('bekleyen oturum çıkış yapabilir', async () => {
    const ilk = await giris(ADMIN);
    await totpKur(ilk.c);
    const ikinci = await giris(ADMIN);
    await sunucu.post('/api/auth/logout').set('Cookie', ikinci.c).expect(204);
    await sunucu.get('/api/me').set('Cookie', ikinci.c).expect(401);
  });

  it('aynı kod ikinci girişte kullanılamaz (tekrar koruması)', async () => {
    const ilk = await giris(ADMIN);
    const { secret } = await totpKur(ilk.c);
    const kod = generateSync({ secret });

    const a = await giris(ADMIN);
    await sunucu.post('/api/auth/totp').set('Cookie', a.c).send({ code: kod }).expect(200);

    // Aynı kod, yeni oturum: zaman adımı harcandığı için geçmemeli.
    const b = await giris(ADMIN);
    const res = await sunucu.post('/api/auth/totp').set('Cookie', b.c).send({ code: kod }).expect(401);
    expect(res.body.code).toBe('TOTP_INVALID');
  });

  // D10: eşzamanlı aynı kod. HTTP yarışı testte güvenilir tetiklenmediği için koşullu yazım
  // doğrudan denenir: aynı (ya da eski) adım ikinci kez yazılamaz.
  it('aynı zaman adımı ikinci kez kabul edilmez (koşullu yazım, D10)', async () => {
    const ilk = await giris(ADMIN);
    const { secret } = await totpKur(ilk.c);
    const kod = generateSync({ secret });
    const a = await giris(ADMIN);
    await sunucu.post('/api/auth/totp').set('Cookie', a.c).send({ code: kod }).expect(200);
    const repo = app.get(TotpRepository, { strict: false });
    const { rows } = await pool.query('SELECT last_step::text AS s FROM iam.user_totp WHERE user_id = $1', [adminId]);
    const adim = Number(rows[0].s);
    expect(await repo.transaction((trx) => repo.setLastStep(trx, adminId, adim))).toBe(false);
    expect(await repo.transaction((trx) => repo.setLastStep(trx, adminId, adim - 1))).toBe(false);
  });

  it('TOTP kurulu değilken kod ucu çağrılamaz', async () => {
    const { c } = await giris(ADMIN);
    const res = await sunucu.post('/api/auth/totp').set('Cookie', c).send({ code: '123456' }).expect(400);
    expect(res.body.code).toBe('TOTP_NOT_ENABLED');
  });
});

describe('kurtarma kodları', () => {
  it('kurtarma kodu girişi tamamlar ve bir kez kullanılır', async () => {
    const ilk = await giris(ADMIN);
    const { recoveryCodes } = await totpKur(ilk.c);
    const kod = recoveryCodes[0]!;

    const a = await giris(ADMIN);
    const res = await sunucu.post('/api/auth/totp').set('Cookie', a.c).send({ code: kod }).expect(200);
    expect(res.body.usedRecoveryCode).toBe(true);
    expect(res.body.remainingRecoveryCodes).toBe(7);
    await sunucu.get('/api/__totp/normal').set('Cookie', a.c).expect(200);

    // Aynı kod ikinci kez geçmez.
    const b = await giris(ADMIN);
    const tekrar = await sunucu.post('/api/auth/totp').set('Cookie', b.c).send({ code: kod }).expect(401);
    expect(tekrar.body.code).toBe('TOTP_INVALID');
  });

  it('büyük harf ve tiresiz yazılan kurtarma kodu kabul edilir', async () => {
    const ilk = await giris(ADMIN);
    const { recoveryCodes } = await totpKur(ilk.c);

    const a = await giris(ADMIN);
    await sunucu
      .post('/api/auth/totp')
      .set('Cookie', a.c)
      .send({ code: recoveryCodes[1]!.toUpperCase().replace('-', '') })
      .expect(200);
  });

  it('başka kullanıcının kurtarma kodu işe yaramaz', async () => {
    const yonetici = await giris(ADMIN);
    const { recoveryCodes } = await totpKur(yonetici.c);

    const kullanici = await giris(KULLANICI);
    await totpKur(kullanici.c);
    await sunucu.post('/api/auth/logout').set('Cookie', kullanici.c).expect(204);

    const tekrar = await giris(KULLANICI);
    const res = await sunucu
      .post('/api/auth/totp')
      .set('Cookie', tekrar.c)
      .send({ code: recoveryCodes[0]! })
      .expect(401);
    expect(res.body.code).toBe('TOTP_INVALID');
  });
});

describe('hassas izin ve TOTP', () => {
  it('TOTP yoksa hassas uç TOTP_REQUIRED verir, kurulunca açılır', async () => {
    const { c } = await giris(ADMIN);
    const once = await sunucu.get('/api/__totp/hassas').set('Cookie', c).expect(403);
    expect(once.body.code).toBe('TOTP_REQUIRED');

    const { secret } = await totpKur(c);
    // Kurulum sonrası yeni giriş: kodla tamamlanınca hassas uç açılmalı.
    await sunucu.post('/api/auth/logout').set('Cookie', c).expect(204);
    const yeni = await giris(ADMIN);
    await sunucu
      .post('/api/auth/totp')
      .set('Cookie', yeni.c)
      .send({ code: generateSync({ secret }) })
      .expect(200);
    await sunucu.get('/api/__totp/hassas').set('Cookie', yeni.c).expect(200);
  });

  it('hassas izni olan kullanıcı TOTP’sini kaldıramaz', async () => {
    const { c } = await giris(ADMIN);
    const { secret } = await totpKur(c);
    await sunucu.post('/api/auth/logout').set('Cookie', c).expect(204);
    const yeni = await giris(ADMIN);
    await sunucu
      .post('/api/auth/totp')
      .set('Cookie', yeni.c)
      .send({ code: generateSync({ secret }) })
      .expect(200);

    const res = await sunucu.delete('/api/auth/totp').set('Cookie', yeni.c).expect(409);
    expect(res.body.code).toBe('TOTP_REQUIRED_BY_PERMISSION');
  });

  it('hassas izni olmayan kullanıcı TOTP’sini kaldırabilir', async () => {
    const { c } = await giris(KULLANICI);
    const { secret } = await totpKur(c);
    await sunucu.post('/api/auth/logout').set('Cookie', c).expect(204);
    const yeni = await giris(KULLANICI);
    await sunucu
      .post('/api/auth/totp')
      .set('Cookie', yeni.c)
      .send({ code: generateSync({ secret }) })
      .expect(200);

    await sunucu.delete('/api/auth/totp').set('Cookie', yeni.c).expect(204);

    // Kayıtlar gerçekten silinmiş olmalı.
    const kalan = await pool.query('SELECT 1 FROM iam.user_totp WHERE user_id = $1', [kullaniciId]);
    expect(kalan.rowCount).toBe(0);
    const kodlar = await pool.query('SELECT 1 FROM iam.totp_recovery_codes WHERE user_id = $1', [
      kullaniciId,
    ]);
    expect(kodlar.rowCount).toBe(0);
  });
});

describe('step-up doğrulama', () => {
  it('doğru kod stepup_at alanını tazeler', async () => {
    const ilk = await giris(ADMIN);
    const { secret } = await totpKur(ilk.c);
    await sunucu.post('/api/auth/logout').set('Cookie', ilk.c).expect(204);

    const yeni = await giris(ADMIN);
    await sunucu
      .post('/api/auth/totp')
      .set('Cookie', yeni.c)
      .send({ code: generateSync({ secret }) })
      .expect(200);

    const id = yeni.c.split('=')[1];
    // Girişteki kod code_stepup_at yazmaz (ham indirme için sayılmaz, 28 Kasım)
    const once = await pool.query<{ code_stepup_at: Date | null }>(
      'SELECT code_stepup_at FROM iam.sessions WHERE id = $1',
      [id],
    );
    expect(once.rows[0]!.code_stepup_at).toBeNull();
    await pool.query('UPDATE iam.sessions SET stepup_at = NULL WHERE id = $1', [id]);

    // Aynı kod tekrar kullanılamaz; bir sonraki zaman adımını beklemek yerine
    // last_step geri alınıp kodun yeniden geçerli olması sağlanıyor.
    await pool.query('UPDATE iam.user_totp SET last_step = NULL WHERE user_id = $1', [adminId]);
    await sunucu
      .post('/api/auth/totp/stepup')
      .set('Cookie', yeni.c)
      .send({ code: generateSync({ secret }) })
      .expect(204);

    const satir = await pool.query<{ stepup_at: Date | null; code_stepup_at: Date | null }>(
      'SELECT stepup_at, code_stepup_at FROM iam.sessions WHERE id = $1',
      [id],
    );
    expect(satir.rows[0]!.stepup_at).not.toBeNull();
    expect(satir.rows[0]!.code_stepup_at).not.toBeNull();
  });

  it('yanlış kod step-up yapmaz', async () => {
    const ilk = await giris(ADMIN);
    const { secret } = await totpKur(ilk.c);
    await sunucu.post('/api/auth/logout').set('Cookie', ilk.c).expect(204);
    const yeni = await giris(ADMIN);
    await sunucu
      .post('/api/auth/totp')
      .set('Cookie', yeni.c)
      .send({ code: generateSync({ secret }) })
      .expect(200);

    const res = await sunucu
      .post('/api/auth/totp/stepup')
      .set('Cookie', yeni.c)
      .send({ code: '000000' })
      .expect(401);
    expect(res.body.code).toBe('TOTP_INVALID');
  });
});

describe('denetim kaydı', () => {
  it('TOTP işlemleri audit.log’a yazılır', async () => {
    const { c } = await giris(ADMIN);
    const { secret } = await totpKur(c);
    await sunucu.post('/api/auth/logout').set('Cookie', c).expect(204);
    const yeni = await giris(ADMIN);
    await sunucu
      .post('/api/auth/totp')
      .set('Cookie', yeni.c)
      .send({ code: generateSync({ secret }) })
      .expect(200);

    const satirlar = await pool.query<{ action: string }>(
      'SELECT action FROM audit.log WHERE actor_id = $1 ORDER BY id DESC LIMIT 20',
      [adminId],
    );
    const eylemler = satirlar.rows.map((r) => r.action);
    expect(eylemler).toContain('auth.totp_setup_started');
    expect(eylemler).toContain('auth.totp_enabled');
    expect(eylemler).toContain('auth.totp_verified');
  });
});

describe('güvenlik düzeltmeleri', () => {
  it('onaylı kurulum varken yeniden kurulum başlatılamaz (2FA kod sorulmadan sıfırlanamaz)', async () => {
    const { c } = await giris(ADMIN);
    await totpKur(c);
    const once = await pool.query<{ secret_enc: Buffer }>(
      'SELECT secret_enc FROM iam.user_totp WHERE user_id = $1',
      [adminId],
    );

    const res = await sunucu.post('/api/auth/totp/setup').set('Cookie', c).expect(409);
    expect(res.body.code).toBe('TOTP_ALREADY_ENABLED');

    const sonra = await pool.query<{ secret_enc: Buffer; confirmed_at: Date | null }>(
      'SELECT secret_enc, confirmed_at FROM iam.user_totp WHERE user_id = $1',
      [adminId],
    );
    expect(sonra.rows[0]!.confirmed_at).not.toBeNull();
    expect(sonra.rows[0]!.secret_enc.equals(once.rows[0]!.secret_enc)).toBe(true);
  });

  it('aynı oturumda 5 yanlış kodda oturum kapanır', async () => {
    const ilk = await giris(ADMIN);
    await totpKur(ilk.c);
    const bekleyen = await giris(ADMIN);
    expect(bekleyen.needsTotp).toBe(true);

    for (let i = 0; i < 4; i++) {
      const res = await sunucu
        .post('/api/auth/totp')
        .set('Cookie', bekleyen.c)
        .send({ code: '000000' })
        .expect(401);
      expect(res.body.code).toBe('TOTP_INVALID');
    }
    const besinci = await sunucu
      .post('/api/auth/totp')
      .set('Cookie', bekleyen.c)
      .send({ code: '000000' })
      .expect(401);
    expect(besinci.body.code).toBe('UNAUTHENTICATED');

    // Oturum kapandı: artık hiçbir uç açılmaz, baştan giriş gerekir.
    await sunucu.get('/api/me').set('Cookie', bekleyen.c).expect(401);
    // Diğer oturum etkilenmedi.
    await sunucu.get('/api/me').set('Cookie', ilk.c).expect(200);
  });
});

describe('2FA kaldırma yeniden doğrulama ister', () => {
  it('son doğrulama eskiyse 403 STEPUP_REQUIRED ve kurulum yerinde kalır', async () => {
    const { c } = await giris(KULLANICI);
    await totpKur(c);
    // Bu oturumda hiç kod doğrulanmadı (kurulum onayı step-up sayılmaz).
    const res = await sunucu.delete('/api/auth/totp').set('Cookie', c).expect(403);
    expect(res.body.code).toBe('STEPUP_REQUIRED');

    const kalan = await pool.query('SELECT 1 FROM iam.user_totp WHERE user_id = $1', [kullaniciId]);
    expect(kalan.rowCount).toBe(1);
  });

  it('kod doğrulandıktan sonra kaldırılır', async () => {
    const { c } = await giris(KULLANICI);
    const { secret } = await totpKur(c);
    await sunucu
      .post('/api/auth/totp/stepup')
      .set('Cookie', c)
      .send({ code: generateSync({ secret }) })
      .expect(204);
    await sunucu.delete('/api/auth/totp').set('Cookie', c).expect(204);
  });

  it('yarım kalmış (onaylanmamış) kurulum kod sorulmadan silinir', async () => {
    const { c } = await giris(KULLANICI);
    await sunucu.post('/api/auth/totp/setup').set('Cookie', c).expect(200);
    await sunucu.delete('/api/auth/totp').set('Cookie', c).expect(204);
  });
});

describe('üçüncü tur düzeltmeleri', () => {
  const yanlisKod = (c: string) =>
    sunucu.post('/api/auth/totp').set('Cookie', c).send({ code: '000000' }).expect(401);

  it('yeniden giriş yaparak denenen yanlış kodlar hesabı kilitler (10. yanlışta)', async () => {
    const ilk = await giris(ADMIN);
    await totpKur(ilk.c);

    // Her oturum 5 yanlışta kapanır; parolayı bilen biri (başka IP) yeniden girip devam eder.
    const SALDIRGAN = '203.0.113.9';
    for (let tur = 0; tur < 2; tur++) {
      const res = await sunucu
        .post('/api/auth/login')
        .set('X-Forwarded-For', SALDIRGAN)
        .send({ email: ADMIN, password: PAROLA })
        .expect(200);
      const c = cerez(res);
      for (let i = 0; i < 5; i++)
        await sunucu.post('/api/auth/totp').set('Cookie', c).set('X-Forwarded-For', SALDIRGAN).send({ code: '000000' }).expect(401);
    }

    // Parola adımı geçse de (bekleyen giriş) saldırganın IP'si "bilinen" sayılmaz: kilit tutar
    const res = await sunucu
      .post('/api/auth/login')
      .set('X-Forwarded-For', SALDIRGAN)
      .send({ email: ADMIN, password: PAROLA })
      .expect(403);
    expect(res.body.code).toBe('ACCOUNT_LOCKED');
    // Asıl kullanıcı daha önce girişini tamamladığı IP'den girebilir
    await sunucu.post('/api/auth/login').send({ email: ADMIN, password: PAROLA }).expect(200);
  });

  it('parola doğru girilince sayaç sıfırlanmaz, kod doğrulanınca sıfırlanır', async () => {
    const ilk = await giris(ADMIN);
    const { secret } = await totpKur(ilk.c);
    const sayac = async () =>
      (
        await pool.query<{ n: number }>(
          'SELECT failed_login_count AS n FROM iam.users WHERE id = $1',
          [adminId],
        )
      ).rows[0]!.n;

    const bekleyen = await giris(ADMIN);
    for (let i = 0; i < 3; i++) await yanlisKod(bekleyen.c);
    expect(await sayac()).toBe(3);

    // Yeni giriş (parola doğru) sayacı sıfırlamaz: 2FA henüz geçilmedi.
    const ikinci = await giris(ADMIN);
    expect(await sayac()).toBe(3);

    await sunucu
      .post('/api/auth/totp')
      .set('Cookie', ikinci.c)
      .send({ code: generateSync({ secret }) })
      .expect(200);
    expect(await sayac()).toBe(0);
  });
});

describe('kurtarma kodları ve yöneticinin 2FA sıfırlaması (28 Kasım, D)', () => {
  /** Kurar, çıkıp kodla yeniden girer (giriş kodu stepup_at'i tazeler). */
  async function kurVeGir(email: string): Promise<{ c: string; secret: string; recoveryCodes: string[] }> {
    const ilk = await giris(email);
    const k = await totpKur(ilk.c);
    await sunucu.post('/api/auth/logout').set('Cookie', ilk.c).expect(204);
    const yeni = await giris(email);
    await sunucu.post('/api/auth/totp').set('Cookie', yeni.c).send({ code: generateSync({ secret: k.secret }) }).expect(200);
    await pool.query('UPDATE iam.user_totp SET last_step = NULL WHERE confirmed_at IS NOT NULL');
    return { c: yeni.c, ...k };
  }

  it('/me kalan kodu verir; yenileme son 5 dk kod ister, eski kodları geçersiz kılar', async () => {
    const { c, recoveryCodes: eski } = await kurVeGir(KULLANICI);
    expect((await sunucu.get('/api/me').set('Cookie', c).expect(200)).body.recoveryCodesLeft).toBe(8);

    const yeni = await sunucu.post('/api/auth/totp/recovery-codes').set('Cookie', c).expect(200);
    expect(yeni.body.recoveryCodes).toHaveLength(8);
    expect(yeni.body.recoveryCodes.some((k: string) => eski.includes(k))).toBe(false);

    // Eski kurtarma koduyla giriş artık tamamlanmaz
    await sunucu.post('/api/auth/logout').set('Cookie', c).expect(204);
    const g = await giris(KULLANICI);
    expect((await sunucu.post('/api/auth/totp').set('Cookie', g.c).send({ code: eski[0] }).expect(401)).body.code).toBe('TOTP_INVALID');

    // Kod tazeliği geçmişse 403 STEPUP_REQUIRED
    const taze = await giris(KULLANICI);
    await sunucu.post('/api/auth/totp').set('Cookie', taze.c).send({ code: yeni.body.recoveryCodes[0] }).expect(200);
    await pool.query('UPDATE iam.sessions SET stepup_at = NULL WHERE user_id = $1', [kullaniciId]);
    const r = await sunucu.post('/api/auth/totp/recovery-codes').set('Cookie', taze.c).expect(403);
    expect(r.body.code).toBe('STEPUP_REQUIRED');
    expect((await sunucu.get('/api/me').set('Cookie', taze.c).expect(200)).body.recoveryCodesLeft).toBe(7);
  });

  it('2FA kurulu değilse /me kalan kodu null', async () => {
    const { c } = await giris(KULLANICI);
    expect((await sunucu.get('/api/me').set('Cookie', c).expect(200)).body.recoveryCodesLeft).toBeNull();
  });

  it('süper yönetici başkasının 2FA’sını sıfırlar: kayıt silinir, oturumları kapanır, günlüğe yazılır', async () => {
    const hedef = await kurVeGir(KULLANICI);
    const admin = await kurVeGir(ADMIN);

    // Yönetici olmayan sıfırlayamaz; kendi 2FA'sı bu yoldan sıfırlanmaz
    expect((await sunucu.post(`/api/users/${adminId}/totp/reset`).set('Cookie', hedef.c).expect(403)).body.code).toBe('FORBIDDEN');
    expect((await sunucu.post(`/api/users/${adminId}/totp/reset`).set('Cookie', admin.c).expect(409)).body.code).toBe('TOTP_RESET_SELF');

    // Kod tazeliği yoksa önce kod ister
    await pool.query('UPDATE iam.sessions SET stepup_at = NULL WHERE user_id = $1', [adminId]);
    expect((await sunucu.post(`/api/users/${kullaniciId}/totp/reset`).set('Cookie', admin.c).expect(403)).body.code).toBe('STEPUP_REQUIRED');
    await pool.query('UPDATE iam.user_totp SET last_step = NULL WHERE user_id = $1', [adminId]);
    await sunucu.post('/api/auth/totp/stepup').set('Cookie', admin.c).send({ code: generateSync({ secret: admin.secret }) }).expect(204);

    await sunucu.post(`/api/users/${kullaniciId}/totp/reset`).set('Cookie', admin.c).expect(204);
    expect((await pool.query('SELECT 1 FROM iam.user_totp WHERE user_id = $1', [kullaniciId])).rowCount).toBe(0);
    expect((await pool.query('SELECT 1 FROM iam.totp_recovery_codes WHERE user_id = $1', [kullaniciId])).rowCount).toBe(0);
    await sunucu.get('/api/me').set('Cookie', hedef.c).expect(401);
    const log = await pool.query(
      `SELECT actor_id::text AS actor FROM audit.log WHERE action = 'auth.totp_reset' AND subject_id = $1 ORDER BY id DESC LIMIT 1`,
      [kullaniciId],
    );
    expect(log.rows[0]).toEqual({ actor: adminId });
    // 2FA'sı olmayana ikinci kez: 409
    expect((await sunucu.post(`/api/users/${kullaniciId}/totp/reset`).set('Cookie', admin.c).expect(409)).body.code).toBe('TOTP_NOT_ENABLED');
    // Olmayan kullanıcı
    await sunucu.post('/api/users/999999999/totp/reset').set('Cookie', admin.c).expect(404);
  });
});
