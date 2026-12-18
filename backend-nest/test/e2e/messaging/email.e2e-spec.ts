// E-posta: Ayarlar → E-posta uçları ve parola bağlantısı e-postaları.
// Gerçek SMTP'ye gidilmez: MailDriverBuilder yerine giden postaları kaydeden test kurucusu takılır.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
// .env'deki SMTP yedeği bu testleri etkilemesin (yedek kapalı = panel ayarı sınanır)
process.env.SMTP_HOST = '';

import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../../../src/app.module.js';
import { ApiExceptionFilter } from '../../../src/common/http/api-exception.filter.js';
import { LoginRateLimitGuard } from '../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../src/modules/auth/lib/password.js';
import { PasswordTokenService } from '../../../src/modules/auth/services/password-token.service.js';
import {
  MailSendError,
  type MailGonderim,
} from '../../../src/modules/mail/mail.types.js';
import {
  MailDriverBuilder,
  MailService,
} from '../../../src/modules/mail/services/mail.service.js';
import { cerez, kullaniciYaz } from '../../helpers/e2e.js';

const ADMIN = 'e2e-mail-admin@ozbag.local';
const YONETICI = 'e2e-mail-user@ozbag.local';
const PAROLA = 'E2eParola123';
const SMTP_PAROLA = 'smtp-parolasi-0099';

/** Hangi hesapla kurulduğunu ve giden postaları tutan test kurucusu. */
const kurucu = {
  giden: [] as { hesap: string; m: MailGonderim }[],
  hata: null as MailSendError | null,
  kur(h: { provider: string; secret: string } | null) {
    const hesap = h && h.provider === 'smtp' ? `smtp:${h.secret}` : 'sahte';
    return {
      name: hesap,
      send: async (m: MailGonderim) => {
        if (this.hata && hesap !== 'sahte') throw this.hata;
        this.giden.push({ hesap, m });
        return { messageId: 'x' };
      },
    };
  },
};

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let parola: PasswordTokenService;
let posta: MailService;
let tenantId: string;
let adminId: string;
let ilkKayit: string;

const giris = async (email: string) =>
  cerez(
    await sunucu
      .post('/api/auth/login')
      .send({ email, password: PAROLA })
      .expect(200),
  );

const govde = (o: Record<string, unknown> = {}) => ({
  driver: 'smtp',
  host: 'smtp.ozbag.local',
  port: 587,
  security: 'starttls',
  username: 'anket@ozbag.local',
  from: 'anket@ozbag.local',
  fromName: 'Özbağ Anket',
  secret: SMTP_PAROLA,
  ...o,
});

beforeAll(async () => {
  const modul = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(MailDriverBuilder)
    .useValue(kurucu)
    .compile();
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
  parola = modul.get(PasswordTokenService, { strict: false });
  posta = modul.get(MailService, { strict: false });
  pool = new Pool({ connectionString: process.env.DATABASE_URL });

  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Posta','e2e-email')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      )
    ).rows[0].id;
    adminId = await kullaniciYaz(
      c,
      tenantId,
      ozet,
      ADMIN,
      'E2E Posta Admini',
      true,
    );
    await kullaniciYaz(
      c,
      tenantId,
      ozet,
      YONETICI,
      'E2E Posta Yöneticisi',
      false,
    );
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
  await pool.query('DELETE FROM dist.channel_accounts WHERE tenant_id = $1', [
    tenantId,
  ]);
  await pool.query(
    `DELETE FROM sys.settings WHERE tenant_id = $1 AND key = 'general.company_name'`,
    [tenantId],
  );
  const davetli = `SELECT id FROM iam.users WHERE tenant_id = $1 AND email LIKE 'e2e-davetli-%'`;
  await pool.query(
    `DELETE FROM iam.password_tokens WHERE user_id IN (${davetli})`,
    [tenantId],
  );
  await pool.query(`DELETE FROM iam.users WHERE id IN (${davetli})`, [
    tenantId,
  ]);
  // Hesap veritabanından silindi; servisin 60 sn önbelleği de silinsin (eski SMTP'yi tutmasın)
  posta.unut(tenantId);
  kurucu.giden = [];
  kurucu.hata = null;
});

const kayitlar = async (onek: string) =>
  (
    await pool.query(
      `SELECT action, meta FROM audit.log WHERE tenant_id=$1 AND id > $2::bigint AND action LIKE $3 ORDER BY id`,
      [tenantId, ilkKayit, `${onek}%`],
    )
  ).rows as { action: string; meta: Record<string, unknown> }[];

describe('Ayarlar → E-posta', () => {
  it('oturumsuz 401, süper admin olmayan 403', async () => {
    await sunucu.get('/api/settings/email').expect(401);
    const o = await giris(YONETICI);
    await sunucu.get('/api/settings/email').set('Cookie', o).expect(403);
    await sunucu
      .put('/api/settings/email')
      .set('Cookie', o)
      .send(govde())
      .expect(403);
    await sunucu
      .post('/api/settings/email/test')
      .set('Cookie', o)
      .send({ to: 'a@b.co' })
      .expect(403);
  });

  it('hiç kaydedilmemişken "gönderme" ve boş alanlar', async () => {
    const o = await giris(ADMIN);
    const r = await sunucu
      .get('/api/settings/email')
      .set('Cookie', o)
      .expect(200);
    expect(r.body).toEqual({
      driver: 'log',
      host: '',
      port: 587,
      security: 'starttls',
      username: '',
      from: '',
      fromName: '',
      secretSet: false,
      secretLast4: null,
      source: 'none',
    });
  });

  it('alan kuralları 422', async () => {
    const o = await giris(ADMIN);
    const r = await sunucu
      .put('/api/settings/email')
      .set('Cookie', o)
      .send(govde({ host: 'kötü sunucu', port: 70000, from: 'adres-degil' }))
      .expect(422);
    expect(r.body.fields).toEqual({
      host: 'required',
      port: 'range',
      from: 'email',
    });
  });

  it('kullanıcı adı varken ilk kayıtta parola zorunlu; kaydedince geri okunmaz, denetimde yok', async () => {
    const o = await giris(ADMIN);
    const bos = await sunucu
      .put('/api/settings/email')
      .set('Cookie', o)
      .send(govde({ secret: '' }))
      .expect(422);
    expect(bos.body.fields).toEqual({ secret: 'required' });
    const r = await sunucu
      .put('/api/settings/email')
      .set('Cookie', o)
      .send(govde())
      .expect(200);
    expect(r.body).toMatchObject({
      driver: 'smtp',
      host: 'smtp.ozbag.local',
      secretSet: true,
      secretLast4: '0099',
    });
    expect(JSON.stringify(r.body)).not.toContain(SMTP_PAROLA);
    const k = await kayitlar('setting.email');
    expect(k.at(-1)?.action).toBe('setting.email');
    expect(JSON.stringify(k)).not.toContain(SMTP_PAROLA);
  });

  it('sunucu, port ya da kullanıcı değişince parola yeniden istenir; yalnız gönderen değişince istenmez', async () => {
    const o = await giris(ADMIN);
    await sunucu
      .put('/api/settings/email')
      .set('Cookie', o)
      .send(govde())
      .expect(200);
    for (const degisen of [
      { host: 'smtp.kotu.ornek' },
      { port: 2525 },
      { username: 'baskasi' },
    ]) {
      const r = await sunucu
        .put('/api/settings/email')
        .set('Cookie', o)
        .send(govde({ ...degisen, secret: '' }))
        .expect(422);
      expect(r.body.fields).toEqual({ secret: 'required' });
    }
    await sunucu
      .put('/api/settings/email')
      .set('Cookie', o)
      .send(govde({ fromName: 'Yeni Ad', secret: '' }))
      .expect(200);
  });

  it('kimliksiz SMTP parolasız kaydedilir', async () => {
    const o = await giris(ADMIN);
    const r = await sunucu
      .put('/api/settings/email')
      .set('Cookie', o)
      .send(govde({ username: '', secret: '' }))
      .expect(200);
    expect(r.body).toMatchObject({
      driver: 'smtp',
      username: '',
      secretSet: false,
      secretLast4: null,
    });
  });

  it('deneme e-postası kayıtlı hesapla; hata kodu döner; denetimde adres maskeli', async () => {
    const o = await giris(ADMIN);
    await sunucu
      .put('/api/settings/email')
      .set('Cookie', o)
      .send(govde())
      .expect(200);
    await sunucu
      .post('/api/settings/email/test')
      .set('Cookie', o)
      .send({ to: 'adres-degil' })
      .expect(422);
    const ok = await sunucu
      .post('/api/settings/email/test')
      .set('Cookie', o)
      .send({ to: 'ayse@ornek.com' })
      .expect(200);
    expect(ok.body).toMatchObject({ ok: true, errorCode: null });
    expect(kurucu.giden.at(-1)).toMatchObject({
      hesap: `smtp:${SMTP_PAROLA}`,
      m: { to: 'ayse@ornek.com' },
    });

    kurucu.hata = new MailSendError('AUTH_FAILED');
    const bad = await sunucu
      .post('/api/settings/email/test')
      .set('Cookie', o)
      .send({ to: 'ayse@ornek.com' })
      .expect(200);
    expect(bad.body).toMatchObject({ ok: false, errorCode: 'AUTH_FAILED' });
    const t = await kayitlar('setting.emailTest');
    expect(t.slice(-2).map((x) => x.meta)).toEqual([
      { to: 'a•••@ornek.com', ok: true },
      { to: 'a•••@ornek.com', ok: false, errorCode: 'AUTH_FAILED' },
    ]);
  });
});

describe('parola bağlantısı e-postası', () => {
  const smtpKur = async () => {
    const o = await giris(ADMIN);
    await sunucu
      .put('/api/settings/email')
      .set('Cookie', o)
      .send(govde())
      .expect(200);
  };

  it('yönetici daveti: davetliye kurumun SMTP hesabıyla, bağlantı ve kurum adıyla gider', async () => {
    await smtpKur();
    await pool.query(
      `INSERT INTO sys.settings (tenant_id, key, value) VALUES ($1, 'general.company_name', '"Özbağ Tekstil"')`,
      [tenantId],
    );
    const s = await parola.inviteNewUser(
      tenantId,
      'Deniz Yılmaz',
      `e2e-davetli-${Date.now()}@ornek.com`,
      adminId,
      null,
    );
    await parola.sonPosta;
    const g = kurucu.giden.at(-1)!;
    expect(g.hesap).toBe(`smtp:${SMTP_PAROLA}`);
    expect(g.m.subject).toBe("Özbağ Tekstil: Anket Sistemi'ne davet edildiniz");
    expect(g.m.text).toContain('Merhaba Deniz');
    expect(g.m.text).toContain(s.link);
  });

  it('parolamı unuttum: kayıtlı kullanıcıya sıfırlama postası; kayıtsız adrese hiçbir şey', async () => {
    await smtpKur();
    await sunucu
      .post('/api/auth/forgot-password')
      .send({ email: 'yok-boyle-biri@ornek.com' })
      .expect(204);
    await parola.sonPosta;
    expect(kurucu.giden).toHaveLength(0);

    await sunucu
      .post('/api/auth/forgot-password')
      .send({ email: YONETICI })
      .expect(204);
    await parola.sonPosta;
    expect(kurucu.giden.at(-1)?.m).toMatchObject({
      to: YONETICI,
      subject: 'E2E Posta: parola sıfırlama',
    });
  });

  it('SMTP hesabı yoksa sahte sürücüye düşer; SMTP hatası isteği bozmaz', async () => {
    await parola.inviteNewUser(
      tenantId,
      'Ece Kara',
      `e2e-davetli-${Date.now()}@ornek.com`,
      adminId,
      null,
    );
    await parola.sonPosta;
    expect(kurucu.giden.at(-1)?.hesap).toBe('sahte');

    // Ayarlar kaydedilince önbellek silinir: sonraki posta hemen SMTP hesabıyla gider
    await smtpKur();
    await parola.inviteNewUser(
      tenantId,
      'Eda Tan',
      `e2e-davetli-${Date.now()}@ornek.com`,
      adminId,
      null,
    );
    await parola.sonPosta;
    expect(kurucu.giden.at(-1)?.hesap).toBe(`smtp:${SMTP_PAROLA}`);

    kurucu.hata = new MailSendError('CONNECTION_FAILED');
    const s = await parola.inviteNewUser(
      tenantId,
      'Efe Ak',
      `e2e-davetli-${Date.now()}@ornek.com`,
      adminId,
      null,
    );
    await parola.sonPosta;
    expect(s.link).toMatch(/^http/);
  });

  it('yeniden davet de e-postayla gider', async () => {
    await smtpKur();
    const s = await parola.inviteNewUser(
      tenantId,
      'Ada Su',
      `e2e-davetli-${Date.now()}@ornek.com`,
      adminId,
      null,
    );
    await parola.sonPosta;
    kurucu.giden = [];
    const y = await parola.reinvite(s.userId, tenantId, adminId, null);
    await parola.sonPosta;
    expect(kurucu.giden).toHaveLength(1);
    expect(kurucu.giden[0]!.m.text).toContain(y.link);
  });
});
