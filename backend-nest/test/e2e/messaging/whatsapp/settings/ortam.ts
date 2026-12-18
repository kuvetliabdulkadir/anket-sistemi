// Ayarlar → WhatsApp testlerinin ortak kurulumu: uygulama, kurum, yöneticiler ve test sürücü kurucusu.
// Her konu dosyası en üstte ortamiKur('<anahtar>') çağırır; anahtar kurum ve kullanıcı adlarını ayırır.
// Gerçek Meta'ya gidilmez: WhatsappDriverBuilder yerine hangi hesapla kurulduğunu kaydeden test kurucusu.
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
import type { WaGonderim } from '../../../../../src/modules/messaging/messaging.types.js';
import {
  WhatsappDriverBuilder,
  type WaHesabi,
} from '../../../../../src/modules/messaging/services/whatsapp-driver.builder.js';
import { WhatsappRouter } from '../../../../../src/modules/messaging/services/whatsapp-router.service.js';
import { cerez, kullaniciYaz } from '../../../../helpers/e2e.js';

export let ADMIN: string;
export let YONETICI: string;
const PAROLA = 'E2eParola123';
export const META_ANAHTAR = 'EAAG-meta-anahtari-1234';

type Bilgi =
  | { ok: true; phone: string; name: string; quality: string | null }
  | { ok: false; code: string };
const IYI: Bilgi = {
  ok: true,
  phone: '+1 555 0100',
  name: 'Özbağ',
  quality: 'GREEN',
};

/** Test kurucusu: gönderimler hangi hesapla gitti; bağlantı denemesi sonucu ayarlanabilir. */
export const kurucu = {
  giden: [] as { hesap: string; m: WaGonderim }[],
  bilgi: IYI as Bilgi,
  kur(h: WaHesabi | null) {
    const hesap =
      h?.provider === 'meta'
        ? `meta:${h.settings.phoneNumberId}:${h.secret}`
        : 'sahte';
    return {
      name: hesap,
      send: async (m: WaGonderim) => {
        this.giden.push({ hesap, m });
        return { providerMsgId: 'wamid.t' };
      },
    };
  },
  /** Meta'daki şablon durumu (ad:dil → durum); sorgular kaydedilir. */
  sablonlar: {} as Record<string, 'approved' | 'pending' | 'rejected'>,
  sorulan: [] as string[],
  meta(h: WaHesabi | null) {
    if (h?.provider !== 'meta') return null;
    return {
      info: async () => this.bilgi,
      templateStatus: async (waba: string, ad: string, dil: string) => {
        this.sorulan.push(`${waba}/${ad}/${dil}`);
        return this.sablonlar[`${ad}:${dil}`] ?? 'rejected';
      },
    };
  },
};

let app: NestExpressApplication;
export let pool: Pool;
export let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
export let tenantId: string;
export let ilkKayit: string;
export let router: WhatsappRouter;

export const giris = async (email: string) =>
  cerez(
    await sunucu
      .post('/api/auth/login')
      .send({ email, password: PAROLA })
      .expect(200),
  );

export function ortamiKur(anahtar: string) {
  ADMIN = `e2e-wa-${anahtar}-admin@ozbag.local`;
  YONETICI = `e2e-wa-${anahtar}-user@ozbag.local`;
  beforeAll(async () => {
    const modul = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(WhatsappDriverBuilder)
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
    router = modul.get(WhatsappRouter, { strict: false });
    pool = new Pool({ connectionString: process.env.DATABASE_URL });

    const ozet = await hashPassword(PAROLA);
    const c = await pool.connect();
    try {
      tenantId = (
        await c.query(
          `INSERT INTO sys.tenants (name, slug) VALUES ('E2E WA Ayar','e2e-wa-settings-${anahtar}')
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
    await pool.query(
      `DELETE FROM dist.channel_accounts WHERE tenant_id = $1 AND channel = 'whatsapp'`,
      [tenantId],
    );
    router.unut(tenantId);
    kurucu.giden = [];
    kurucu.bilgi = IYI;
    kurucu.sablonlar = {};
    kurucu.sorulan = [];
    await pool.query(
      `DELETE FROM dist.message_templates WHERE tenant_id = $1`,
      [tenantId],
    );
  });
}
