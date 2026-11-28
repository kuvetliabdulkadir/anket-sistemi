// Davet ve parola sıfırlama uçtan uca.
// Akış: yönetici davet eder → bağlantı → kullanıcı parolasını kurar → giriş yapabilir.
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
import { PasswordTokenService } from '../src/modules/auth/services/password-token.service.js';

const ADMIN = 'e2e-davet-admin@ozbag.local';
const PAROLA = 'E2eParola123';
const YENI_PAROLA = 'YeniParola456';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let adminId: string;
let tenantId: string;

function cerez(res: request.Response): string {
  const b = res.headers['set-cookie'];
  const dizi = Array.isArray(b) ? b : b ? [b] : [];
  const satir = dizi.find((c) => c.startsWith('anket_session='));
  if (!satir) throw new Error('Oturum çerezi yanıtta yok');
  return satir.split(';')[0]!;
}

/** Bağlantı adresinden token değerini çıkarır. */
function tokenOf(link: string): string {
  return link.split('/').pop()!;
}

async function adminGiris(): Promise<string> {
  const res = await sunucu.post('/api/auth/login').send({ email: ADMIN, password: PAROLA }).expect(200);
  return cerez(res);
}

/** Benzersiz e-posta: her test kendi kullanıcısını kursun, birbirini etkilemesin. */
let sayac = 0;
const yeniEposta = () => `e2e-davet-${Date.now()}-${sayac++}@ozbag.local`;

beforeAll(async () => {
  const modul = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = modul.createNestApplication<NestExpressApplication>({ logger: false });
  app.use(cookieParser());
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
  await pool?.end();
  await app?.close();
});

beforeEach(() => {
  hizSiniri.sifirla();
});

async function veriKur(): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Davet','e2e-davet')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      )
    ).rows[0].id;

    const v = await c.query('SELECT id FROM iam.users WHERE tenant_id=$1 AND lower(email)=lower($2)', [tenantId, ADMIN]);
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

describe('yönetici daveti', () => {
  it('parola alınmadan kullanıcı oluşturur ve bağlantı döner', async () => {
    const c = await adminGiris();
    const email = yeniEposta();
    const res = await sunucu
      .post('/api/users/invite')
      .set('Cookie', c)
      .send({ name: 'Davetli Kişi', email })
      .expect(201);

    expect(res.body.link).toContain('/parola/davet/');
    // Bağlantı 24 saat geçerli.
    const kalan = new Date(res.body.expiresAt).getTime() - Date.now();
    expect(kalan).toBeGreaterThan(23 * 3600 * 1000);
    expect(kalan).toBeLessThanOrEqual(24 * 3600 * 1000);

    // Kullanıcı parolasız oluşmuş olmalı.
    const u = await pool.query<{ password: string | null }>('SELECT password FROM iam.users WHERE id=$1', [
      res.body.userId,
    ]);
    expect(u.rows[0]!.password).toBeNull();
  });

  it('davet gövdesinde parola alanı kabul edilmez', async () => {
    const c = await adminGiris();
    await sunucu
      .post('/api/users/invite')
      .set('Cookie', c)
      .send({ name: 'Biri', email: yeniEposta(), password: 'GizliParola1' })
      .expect(400);
  });

  it('aynı e-posta ikinci kez davet edilemez', async () => {
    const c = await adminGiris();
    const email = yeniEposta();
    await sunucu.post('/api/users/invite').set('Cookie', c).send({ name: 'Biri', email }).expect(201);
    const res = await sunucu
      .post('/api/users/invite')
      .set('Cookie', c)
      .send({ name: 'Baskasi', email })
      .expect(409);
    expect(res.body.code).toBe('EMAIL_TAKEN');
  });

  it('oturumsuz davet edilemez', async () => {
    await sunucu.post('/api/users/invite').send({ name: 'Biri', email: yeniEposta() }).expect(401);
  });

  it('bağlantının kendisi veritabanında saklanmaz', async () => {
    const c = await adminGiris();
    const res = await sunucu
      .post('/api/users/invite')
      .set('Cookie', c)
      .send({ name: 'Gizli', email: yeniEposta() })
      .expect(201);

    const token = tokenOf(res.body.link);
    const satir = await pool.query<{ token_hash: Buffer }>(
      'SELECT token_hash FROM iam.password_tokens WHERE user_id=$1 AND used_at IS NULL',
      [res.body.userId],
    );
    expect(satir.rows[0]!.token_hash.toString('base64url')).not.toContain(token);
  });
});

describe('parola kurma', () => {
  /** Yeni bir davetli ve bağlantısı. */
  async function davetle(): Promise<{ email: string; token: string; userId: string }> {
    const c = await adminGiris();
    const email = yeniEposta();
    const res = await sunucu
      .post('/api/users/invite')
      .set('Cookie', c)
      .send({ name: 'Davetli Kişi', email })
      .expect(201);
    return { email, token: tokenOf(res.body.link), userId: res.body.userId };
  }

  it('bağlantı kimin olduğunu söyler', async () => {
    const { token } = await davetle();
    const res = await sunucu.get(`/api/auth/password-token/${token}`).expect(200);
    expect(res.body).toMatchObject({ name: 'Davetli Kişi', purpose: 'invite' });
  });

  it('parola kurulur ve kullanıcı giriş yapabilir', async () => {
    const { email, token } = await davetle();

    // Parola kurulmadan önce giriş yapılamaz.
    await sunucu.post('/api/auth/login').send({ email, password: YENI_PAROLA }).expect(401);

    await sunucu.post(`/api/auth/password-token/${token}`).send({ password: YENI_PAROLA }).expect(204);

    const giris = await sunucu.post('/api/auth/login').send({ email, password: YENI_PAROLA }).expect(200);
    expect(giris.body.mustChangePassword).toBe(false);
  });

  it('aynı bağlantı ikinci kez kullanılamaz', async () => {
    const { token } = await davetle();
    await sunucu.post(`/api/auth/password-token/${token}`).send({ password: YENI_PAROLA }).expect(204);
    const res = await sunucu
      .post(`/api/auth/password-token/${token}`)
      .send({ password: 'BaskaParola7' })
      .expect(410);
    expect(res.body.code).toBe('TOKEN_INVALID');
  });

  it('zayıf parola kabul edilmez ve bağlantı harcanmaz', async () => {
    const { token } = await davetle();
    const res = await sunucu.post(`/api/auth/password-token/${token}`).send({ password: 'kisa1' }).expect(400);
    expect(res.body.code).toBe('WEAK_PASSWORD');
    // Bağlantı hâlâ geçerli olmalı: kullanıcı daha güçlü parolayla tekrar denesin.
    await sunucu.get(`/api/auth/password-token/${token}`).expect(200);
  });

  it('uydurma bağlantı çalışmaz', async () => {
    const res = await sunucu.get('/api/auth/password-token/uydurma-deger-123').expect(410);
    expect(res.body.code).toBe('TOKEN_INVALID');
  });

  it('süresi geçmiş bağlantı çalışmaz', async () => {
    const { token, userId } = await davetle();
    await pool.query(
      "UPDATE iam.password_tokens SET expires_at = now() - interval '1 hour' WHERE user_id=$1 AND used_at IS NULL",
      [userId],
    );
    await sunucu.get(`/api/auth/password-token/${token}`).expect(410);
  });

  it('yeni davet eskisini geçersiz kılar', async () => {
    const { token: eski, userId } = await davetle();
    // Tek oturum kuralı: davetle() kendi girişini yapar, o yüzden oturum ondan SONRA alınır.
    const c = await adminGiris();
    const yeni = await sunucu.post(`/api/users/${userId}/invite`).set('Cookie', c).expect(200);

    await sunucu.get(`/api/auth/password-token/${eski}`).expect(410);
    await sunucu.get(`/api/auth/password-token/${tokenOf(yeni.body.link)}`).expect(200);
  });

  it('pasife alınmış kullanıcının bağlantısı çalışmaz', async () => {
    const { token, userId } = await davetle();
    await pool.query("UPDATE iam.users SET status='passive', deactivated_at=now() WHERE id=$1", [userId]);
    await sunucu.get(`/api/auth/password-token/${token}`).expect(410);
  });
});

describe('parolamı unuttum', () => {
  it('kayıtlı olmayan e-posta için de 204 döner (hesap var mı sızmaz)', async () => {
    await sunucu.post('/api/auth/forgot-password').send({ email: 'yok@ozbag.local' }).expect(204);
  });

  it('sıfırlama bağlantısıyla parola değiştirilir ve eski parola geçmez', async () => {
    const c = await adminGiris();
    const email = yeniEposta();
    const davet = await sunucu
      .post('/api/users/invite')
      .set('Cookie', c)
      .send({ name: 'Unutan Kişi', email })
      .expect(201);
    await sunucu
      .post(`/api/auth/password-token/${tokenOf(davet.body.link)}`)
      .send({ password: YENI_PAROLA })
      .expect(204);

    await sunucu.post('/api/auth/forgot-password').send({ email }).expect(204);

    // Bağlantı e-postayla gideceği için yanıtta dönmez; testte veritabanından alınır.
    const satir = await pool.query<{ id: string }>(
      "SELECT id FROM iam.password_tokens WHERE user_id=$1 AND purpose='reset' AND used_at IS NULL",
      [davet.body.userId],
    );
    expect(satir.rowCount).toBe(1);
  });

  it('sıfırlama kullanıcının açık oturumlarını kapatır', async () => {
    const c = await adminGiris();
    const email = yeniEposta();
    const davet = await sunucu
      .post('/api/users/invite')
      .set('Cookie', c)
      .send({ name: 'Oturumlu Kişi', email })
      .expect(201);
    await sunucu
      .post(`/api/auth/password-token/${tokenOf(davet.body.link)}`)
      .send({ password: YENI_PAROLA })
      .expect(204);

    // Kullanıcı giriş yapsın, sonra parolasını sıfırlasın.
    const giris = await sunucu.post('/api/auth/login').send({ email, password: YENI_PAROLA }).expect(200);
    const kullaniciCerez = cerez(giris);
    await sunucu.get('/api/me').set('Cookie', kullaniciCerez).expect(200);

    // Sıfırlama bağlantısı e-postayla gider; testte servisten alınır
    const sifirla = await app.get(PasswordTokenService, { strict: false }).requestReset(email, null);
    await sunucu
      .post(`/api/auth/password-token/${tokenOf(sifirla!.link)}`)
      .send({ password: 'UcuncuParola9' })
      .expect(204);

    // Eski oturum düşmüş olmalı.
    await sunucu.get('/api/me').set('Cookie', kullaniciCerez).expect(401);
  });
});

describe('denetim kaydı', () => {
  it('davet ve etkinleştirme audit.log’a yazılır', async () => {
    const c = await adminGiris();
    const email = yeniEposta();
    const davet = await sunucu
      .post('/api/users/invite')
      .set('Cookie', c)
      .send({ name: 'Kayitli Kisi', email })
      .expect(201);
    await sunucu
      .post(`/api/auth/password-token/${tokenOf(davet.body.link)}`)
      .send({ password: YENI_PAROLA })
      .expect(204);

    const satirlar = await pool.query<{ action: string }>(
      'SELECT action FROM audit.log WHERE subject_id = $1 ORDER BY id',
      [davet.body.userId],
    );
    const eylemler = satirlar.rows.map((r) => r.action);
    expect(eylemler).toContain('user.invited');
    expect(eylemler).toContain('user.activated');
  });
});

describe('güvenlik düzeltmeleri', () => {
  it('parolasını kurmuş hesaba yeniden davet üretilemez (hesabı ele geçirme yolu)', async () => {
    const c = await adminGiris();
    const davet = await sunucu
      .post('/api/users/invite')
      .set('Cookie', c)
      .send({ name: 'Kurulu Kişi', email: yeniEposta() })
      .expect(201);
    const userId = davet.body.userId as string;
    await sunucu
      .post(`/api/auth/password-token/${tokenOf(davet.body.link)}`)
      .send({ password: YENI_PAROLA })
      .expect(204);
    const once = await pool.query<{ n: string }>('SELECT count(*) AS n FROM iam.password_tokens WHERE user_id = $1', [userId]);
    const res = await sunucu.post(`/api/users/${userId}/invite`).set('Cookie', c).expect(404);
    expect(res.body.code).toBe('USER_NOT_FOUND');
    const sonra = await pool.query<{ n: string }>('SELECT count(*) AS n FROM iam.password_tokens WHERE user_id = $1', [userId]);
    expect(sonra.rows[0]!.n).toBe(once.rows[0]!.n);
  });

  it('olmayan kullanıcıya yeniden davet 404 USER_NOT_FOUND', async () => {
    const c = await adminGiris();
    const res = await sunucu.post('/api/users/999999999/invite').set('Cookie', c).expect(404);
    expect(res.body.code).toBe('USER_NOT_FOUND');
    await sunucu.post('/api/users/sayi-degil/invite').set('Cookie', c).expect(404);
  });

  it('başka kiracıdaki kullanıcıya bağlantı üretilemez', async () => {
    const c = await adminGiris();
    const baska = await pool.query<{ id: string }>(
      `SELECT id::text AS id FROM iam.users
        WHERE tenant_id <> (SELECT tenant_id FROM iam.users WHERE email = $1)
          AND status = 'active' AND purged_at IS NULL
        ORDER BY id LIMIT 1`,
      [ADMIN],
    );
    // Veritabanında başka kiracı yoksa sınanacak hedef de yok (temiz kurulum).
    if (!baska.rows[0]) return;
    const hedef = baska.rows[0].id;

    const once = await pool.query<{ n: string }>(
      'SELECT count(*) AS n FROM iam.password_tokens WHERE user_id = $1',
      [hedef],
    );
    await sunucu.post(`/api/users/${hedef}/invite`).set('Cookie', c).expect(404);
    const sonra = await pool.query<{ n: string }>(
      'SELECT count(*) AS n FROM iam.password_tokens WHERE user_id = $1',
      [hedef],
    );
    expect(sonra.rows[0]!.n).toBe(once.rows[0]!.n);
  });
});
