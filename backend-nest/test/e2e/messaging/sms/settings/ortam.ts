// SMS ayar testlerinin ortak kurulumu: uygulama, kurum, yöneticiler ve test sürücü kurucusu.
// Her konu dosyası en üstte ortamiKur('<anahtar>') çağırır; anahtar kurum ve kullanıcı adlarını ayırır.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { AppModule } from '../../../../../src/app.module.js';
import { ApiExceptionFilter } from '../../../../../src/common/http/api-exception.filter.js';
import { LoginRateLimitGuard } from '../../../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../../../src/modules/auth/lib/password.js';
import {
  SmsSendError,
  type SmsGonderim,
} from '../../../../../src/modules/messaging/messaging.types.js';
import {
  SmsDriverBuilder,
  type BakiyeSonucu,
  type SmsHesabi,
} from '../../../../../src/modules/messaging/services/sms-driver.builder.js';
import { cerez, kullaniciYaz } from '../../../../helpers/e2e.js';

export let ADMIN: string;
export let YONETICI: string;
const PAROLA = 'E2eParola123';
export const HASH = 'im-hash-abcdef0123456789-5566';

/** Test kurucusu: hangi hesapla kurulduğunu ve gidenleri tutar. */
export const kurucu = {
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
export let pool: Pool;
export let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
export let tenantId: string;
let ilkKayit: string;

export async function giris(email: string): Promise<string> {
  const res = await sunucu
    .post('/api/auth/login')
    .send({ email, password: PAROLA })
    .expect(200);
  return cerez(res);
}

export const govde = (o: Record<string, unknown> = {}) => ({
  driver: 'iletimerkezi',
  apiUrl: 'https://api.iletimerkezi.com/v1',
  username: 'im-key-1',
  sender: 'OZBAG',
  lowBalanceAt: 500,
  secret: HASH,
  ...o,
});

export const kayitlar = async () =>
  (
    await pool.query(
      `SELECT action, meta FROM audit.log WHERE tenant_id=$1 AND id > $2::bigint
        AND action LIKE 'setting.sms%' ORDER BY id`,
      [tenantId, ilkKayit],
    )
  ).rows as { action: string; meta: Record<string, unknown> }[];

export function ortamiKur(anahtar: string) {
  ADMIN = `e2e-sms-${anahtar}-admin@ozbag.local`;
  YONETICI = `e2e-sms-${anahtar}-user@ozbag.local`;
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
          `INSERT INTO sys.tenants (name, slug) VALUES ('E2E SMS Ayar','e2e-sms-settings-${anahtar}')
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
}
