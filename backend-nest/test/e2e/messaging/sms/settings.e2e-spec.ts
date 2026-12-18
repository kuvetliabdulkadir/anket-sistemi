// Ayarlar → SMS uçları. Sözleşme: frontend/packages/api/src/settings.ts
// Gerçek sağlayıcıya gidilmez: SmsDriverBuilder yerine kayıt tutan test kurucusu takılır.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../../../../src/app.module.js';
import { ApiExceptionFilter } from '../../../../src/common/http/api-exception.filter.js';
import { LoginRateLimitGuard } from '../../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../../src/modules/auth/lib/password.js';
import {
  SmsSendError,
  type SmsGonderim,
} from '../../../../src/modules/messaging/messaging.types.js';
import {
  SmsDriverBuilder,
  type BakiyeSonucu,
  type SmsHesabi,
} from '../../../../src/modules/messaging/services/sms-driver.builder.js';
import { cerez, kullaniciYaz } from '../../../helpers/e2e.js';

const ADMIN = 'e2e-sms-admin@ozbag.local';
const YONETICI = 'e2e-sms-user@ozbag.local';
const PAROLA = 'E2eParola123';
const HASH = 'im-hash-abcdef0123456789-5566';

/** Test kurucusu: hangi hesapla kurulduğunu ve gidenleri tutar. */
const kurucu = {
  ortam: {
    provider: 'log',
    settings: { apiUrl: '', username: '', sender: 'ANKET', lowBalanceAt: 0 },
    secret: '',
  } as SmsHesabi,
  kurulan: [] as SmsHesabi[],
  giden: [] as SmsGonderim[],
  hata: null as SmsSendError | null,
  bakiyeSonucu: { ok: true, sms: 480 } as BakiyeSonucu,
  ortamHesabi() {
    return this.ortam;
  },
  kur(h: SmsHesabi) {
    this.kurulan.push(h);
    return {
      surucu: {
        name: 'test',
        send: async (m: SmsGonderim) => {
          if (this.hata) throw this.hata;
          this.giden.push(m);
          return { providerMsgId: 'x', segments: 1 };
        },
      },
      bakiye: h.provider === 'log' ? null : async () => this.bakiyeSonucu,
    };
  },
};

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let tenantId: string;
let ilkKayit: string;

async function giris(email: string): Promise<string> {
  const res = await sunucu
    .post('/api/auth/login')
    .send({ email, password: PAROLA })
    .expect(200);
  return cerez(res);
}

const govde = (o: Record<string, unknown> = {}) => ({
  driver: 'iletimerkezi',
  apiUrl: 'https://api.iletimerkezi.com/v1',
  username: 'im-key-1',
  sender: 'OZBAG',
  lowBalanceAt: 500,
  secret: HASH,
  ...o,
});

const kayitlar = async () =>
  (
    await pool.query(
      `SELECT action, meta FROM audit.log WHERE tenant_id=$1 AND id > $2::bigint
        AND action LIKE 'setting.sms%' ORDER BY id`,
      [tenantId, ilkKayit],
    )
  ).rows as { action: string; meta: Record<string, unknown> }[];

beforeAll(async () => {
  const modul = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(SmsDriverBuilder)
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
  pool = new Pool({ connectionString: process.env.DATABASE_URL });

  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E SMS Ayar','e2e-sms-settings')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      )
    ).rows[0].id;
    await kullaniciYaz(c, tenantId, ozet, ADMIN, 'E2E SMS Admini', true);
    await kullaniciYaz(
      c,
      tenantId,
      ozet,
      YONETICI,
      'E2E SMS Yöneticisi',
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
  kurucu.ortam = {
    provider: 'log',
    settings: { apiUrl: '', username: '', sender: 'ANKET', lowBalanceAt: 0 },
    secret: '',
  };
  kurucu.kurulan = [];
  kurucu.giden = [];
  kurucu.hata = null;
  kurucu.bakiyeSonucu = { ok: true, sms: 480 };
});

describe('Ayarlar → SMS', () => {
  it('oturumsuz 401, süper admin olmayan 403', async () => {
    await sunucu.get('/api/settings/sms').expect(401);
    const o = await giris(YONETICI);
    for (const yol of [
      '/api/settings/sms',
      '/api/settings/sms/drivers',
      '/api/settings/sms/status',
    ]) {
      await sunucu.get(yol).set('Cookie', o).expect(403);
    }
    await sunucu
      .put('/api/settings/sms')
      .set('Cookie', o)
      .send(govde())
      .expect(403);
    await sunucu
      .post('/api/settings/sms/test')
      .set('Cookie', o)
      .send({ phone: '05551112233' })
      .expect(403);
  });

  it('sürücü listesi koddaki sürücüler (yazılmamış firma yok)', async () => {
    const o = await giris(ADMIN);
    const r = await sunucu
      .get('/api/settings/sms/drivers')
      .set('Cookie', o)
      .expect(200);
    expect(r.body.map((d: { id: string }) => d.id)).toEqual([
      'iletimerkezi',
      'log',
    ]);
  });

  it('hesap yokken .env yedeği görünür, gizli değer yerine son 4 hane', async () => {
    kurucu.ortam = {
      provider: 'iletimerkezi',
      settings: {
        apiUrl: 'https://api.iletimerkezi.com/v1',
        username: 'env-key',
        sender: 'ENVSMS',
        lowBalanceAt: 0,
      },
      secret: HASH,
    };
    const o = await giris(ADMIN);
    const r = await sunucu
      .get('/api/settings/sms')
      .set('Cookie', o)
      .expect(200);
    expect(r.body).toEqual({
      driver: 'iletimerkezi',
      apiUrl: 'https://api.iletimerkezi.com/v1',
      username: 'env-key',
      sender: 'ENVSMS',
      lowBalanceAt: 0,
      secretSet: true,
      secretLast4: '5566',
    });
    expect(JSON.stringify(r.body)).not.toContain(HASH);
  });

  it('alan kuralları 422 ile döner', async () => {
    const o = await giris(ADMIN);
    const r = await sunucu
      .put('/api/settings/sms')
      .set('Cookie', o)
      .send(
        govde({
          driver: 'netgsm',
          apiUrl: 'http://duz',
          username: ' ',
          sender: 'Ç!',
          lowBalanceAt: -1,
        }),
      )
      .expect(422);
    expect(r.body).toEqual({
      code: 'VALIDATION',
      fields: {
        driver: 'required',
        apiUrl: 'https',
        username: 'required',
        sender: 'format',
        lowBalanceAt: 'range',
      },
    });
  });

  it('ilk kayıtta anahtar zorunlu; kaydedince geri okunmaz, denetimde değeri yok', async () => {
    const o = await giris(ADMIN);
    const bos = await sunucu
      .put('/api/settings/sms')
      .set('Cookie', o)
      .send(govde({ secret: '' }))
      .expect(422);
    expect(bos.body.fields).toEqual({ secret: 'required' });

    const r = await sunucu
      .put('/api/settings/sms')
      .set('Cookie', o)
      .send(govde())
      .expect(200);
    expect(r.body).toMatchObject({
      driver: 'iletimerkezi',
      sender: 'OZBAG',
      secretSet: true,
      secretLast4: '5566',
    });
    expect(JSON.stringify(r.body)).not.toContain(HASH);

    const k = (await kayitlar()).filter((x) => x.action === 'setting.sms');
    expect(k).toHaveLength(1);
    expect(JSON.stringify(k[0]!.meta)).not.toContain(HASH);
    expect(k[0]!.meta.diff).toEqual(
      expect.arrayContaining([
        { field: 'secret', before: '••••', after: 'yeni' },
      ]),
    );
  });

  it('boş anahtarla kaydetmek eskisini korur', async () => {
    const o = await giris(ADMIN);
    await sunucu
      .put('/api/settings/sms')
      .set('Cookie', o)
      .send(govde())
      .expect(200);
    const r = await sunucu
      .put('/api/settings/sms')
      .set('Cookie', o)
      .send(govde({ secret: '', sender: 'YENI' }))
      .expect(200);
    expect(r.body).toMatchObject({ sender: 'YENI', secretLast4: '5566' });
    await sunucu
      .post('/api/settings/sms/test')
      .set('Cookie', o)
      .send({ phone: '0555 111 22 33' })
      .expect(200);
    expect(kurucu.kurulan.at(-1)).toMatchObject({
      provider: 'iletimerkezi',
      secret: HASH,
      settings: { sender: 'YENI' },
    });
  });

  it('adres ya da kullanıcı adı değişince anahtar yeniden istenir (kayıtlı anahtar başka adrese gitmez)', async () => {
    const o = await giris(ADMIN);
    await sunucu
      .put('/api/settings/sms')
      .set('Cookie', o)
      .send(govde())
      .expect(200);
    for (const degisen of [
      { apiUrl: 'https://kotu.ornek.com/v1' },
      { username: 'baskasi' },
    ]) {
      const r = await sunucu
        .put('/api/settings/sms')
        .set('Cookie', o)
        .send(govde({ ...degisen, secret: '' }))
        .expect(422);
      expect(r.body.fields).toEqual({ secret: 'required' });
    }
    // Anahtarla birlikte verilince kaydedilir
    await sunucu
      .put('/api/settings/sms')
      .set('Cookie', o)
      .send(govde({ apiUrl: 'https://api2.iletimerkezi.com/v1' }))
      .expect(200);
  });

  it('.env yedeğindeki anahtar ilk kaydetmede tabloya taşınır', async () => {
    kurucu.ortam = {
      provider: 'iletimerkezi',
      settings: {
        apiUrl: 'https://api.iletimerkezi.com/v1',
        username: 'env-key',
        sender: 'ENVSMS',
        lowBalanceAt: 0,
      },
      secret: HASH,
    };
    const o = await giris(ADMIN);
    await sunucu
      .put('/api/settings/sms')
      .set('Cookie', o)
      .send(govde({ secret: '' }))
      .expect(200);
    kurucu.ortam = {
      provider: 'log',
      settings: { apiUrl: '', username: '', sender: 'ANKET', lowBalanceAt: 0 },
      secret: '',
    };
    await sunucu
      .post('/api/settings/sms/test')
      .set('Cookie', o)
      .send({ phone: '05551112233' })
      .expect(200);
    expect(kurucu.kurulan.at(-1)).toMatchObject({
      provider: 'iletimerkezi',
      secret: HASH,
    });
  });

  it('sahte sürücü anahtarsız kaydedilir; durum bağlı, bakiye yok', async () => {
    const o = await giris(ADMIN);
    const r = await sunucu
      .put('/api/settings/sms')
      .set('Cookie', o)
      .send(govde({ driver: 'log', apiUrl: '', username: '', secret: '' }))
      .expect(200);
    expect(r.body).toMatchObject({ driver: 'log', secretSet: false });
    const d = await sunucu
      .get('/api/settings/sms/status')
      .set('Cookie', o)
      .expect(200);
    expect(d.body).toMatchObject({
      connected: true,
      balance: null,
      errorCode: null,
    });
  });

  it('durum: bakiye sorgusu bağlantıyı dener, sonucu ve bakiyeyi yazar', async () => {
    const o = await giris(ADMIN);
    await sunucu
      .put('/api/settings/sms')
      .set('Cookie', o)
      .send(govde())
      .expect(200);
    const d = await sunucu
      .get('/api/settings/sms/status')
      .set('Cookie', o)
      .expect(200);
    expect(d.body).toMatchObject({
      connected: true,
      balance: 480,
      errorCode: null,
    });
    expect(d.body.lastSuccessAt).not.toBeNull();
    const satir = (
      await pool.query(
        'SELECT balance, last_error_code FROM dist.channel_accounts WHERE tenant_id=$1',
        [tenantId],
      )
    ).rows[0];
    expect(satir).toEqual({ balance: 480, last_error_code: null });

    kurucu.bakiyeSonucu = { ok: false, errorCode: 'AUTH_FAILED' };
    const h = await sunucu
      .get('/api/settings/sms/status')
      .set('Cookie', o)
      .expect(200);
    expect(h.body).toMatchObject({
      connected: false,
      balance: null,
      errorCode: 'AUTH_FAILED',
    });
  });

  it('test SMS: geçersiz numara 422; başarı ve hata sonucu; denetimde yalnız son 4 hane', async () => {
    const o = await giris(ADMIN);
    await sunucu
      .put('/api/settings/sms')
      .set('Cookie', o)
      .send(govde())
      .expect(200);
    const g = await sunucu
      .post('/api/settings/sms/test')
      .set('Cookie', o)
      .send({ phone: '123' })
      .expect(422);
    expect(g.body.fields).toEqual({ phone: 'invalid' });

    const ok = await sunucu
      .post('/api/settings/sms/test')
      .set('Cookie', o)
      .send({ phone: '0555 111 22 33' })
      .expect(200);
    expect(ok.body).toMatchObject({ ok: true, errorCode: null });
    expect(kurucu.giden.at(-1)?.to).toBe('+905551112233');

    kurucu.hata = new SmsSendError('temporary', true, 'NO_BALANCE');
    const bad = await sunucu
      .post('/api/settings/sms/test')
      .set('Cookie', o)
      .send({ phone: '05551112233' })
      .expect(200);
    expect(bad.body).toMatchObject({ ok: false, errorCode: 'NO_BALANCE' });
    kurucu.hata = new SmsSendError('operator_rejected', false);
    const red = await sunucu
      .post('/api/settings/sms/test')
      .set('Cookie', o)
      .send({ phone: '05551112233' })
      .expect(200);
    expect(red.body.errorCode).toBe('OPERATOR_REJECTED');

    const t = (await kayitlar()).filter((x) => x.action === 'setting.smsTest');
    expect(t.slice(-3).map((x) => x.meta)).toEqual([
      { phone: '•••• 2233', ok: true },
      { phone: '•••• 2233', ok: false, errorCode: 'NO_BALANCE' },
      { phone: '•••• 2233', ok: false, errorCode: 'OPERATOR_REJECTED' },
    ]);
    expect(JSON.stringify(t)).not.toContain('5551112233');
  });
});
