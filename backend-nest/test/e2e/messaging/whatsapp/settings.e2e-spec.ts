// Ayarlar → WhatsApp uçları: aç/kapa ve Meta hesabı. Sözleşme: frontend/packages/api/src/settings.ts
// Gerçek Meta'ya gidilmez: WhatsappDriverBuilder yerine hangi hesapla kurulduğunu kaydeden test kurucusu.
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
import type { WaGonderim } from '../../../../src/modules/messaging/messaging.types.js';
import {
  WhatsappDriverBuilder,
  type WaHesabi,
} from '../../../../src/modules/messaging/services/whatsapp-driver.builder.js';
import { WhatsappRouter } from '../../../../src/modules/messaging/services/whatsapp-router.service.js';
import { cerez, kullaniciYaz } from '../../../helpers/e2e.js';

const ADMIN = 'e2e-wa-admin@ozbag.local';
const YONETICI = 'e2e-wa-user@ozbag.local';
const PAROLA = 'E2eParola123';
const META_ANAHTAR = 'EAAG-meta-anahtari-1234';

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
const kurucu = {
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
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let tenantId: string;
let ilkKayit: string;
let router: WhatsappRouter;

const giris = async (email: string) =>
  cerez(
    await sunucu
      .post('/api/auth/login')
      .send({ email, password: PAROLA })
      .expect(200),
  );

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
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E WA Ayar','e2e-wa-settings')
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
  await pool.query(`DELETE FROM dist.message_templates WHERE tenant_id = $1`, [
    tenantId,
  ]);
});

describe('Ayarlar → WhatsApp', () => {
  it('oturumsuz 401, süper admin olmayan 403', async () => {
    await sunucu.get('/api/settings/whatsapp').expect(401);
    const o = await giris(YONETICI);
    await sunucu.get('/api/settings/whatsapp').set('Cookie', o).expect(403);
    await sunucu
      .put('/api/settings/whatsapp')
      .set('Cookie', o)
      .send({ enabled: true })
      .expect(403);
  });

  it('varsayılan kapalı; açınca okunur, sihirbaz özelliği açılır; denetime fark yazılır', async () => {
    const o = await giris(ADMIN);
    expect(
      (await sunucu.get('/api/settings/whatsapp').set('Cookie', o).expect(200))
        .body,
    ).toMatchObject({ enabled: false, connected: false, tokenSet: false });
    expect(
      (
        await sunucu
          .put('/api/settings/whatsapp')
          .set('Cookie', o)
          .send({ enabled: true })
          .expect(200)
      ).body,
    ).toMatchObject({ enabled: true });
    expect(
      (await sunucu.get('/api/settings/whatsapp').set('Cookie', o)).body,
    ).toMatchObject({ enabled: true });
    const meta = (
      await sunucu.get('/api/waves/wizard').set('Cookie', o).expect(200)
    ).body;
    expect(meta.features.whatsapp).toBe(true);

    // Aynı değer tekrar: denetime yazılmaz
    await sunucu
      .put('/api/settings/whatsapp')
      .set('Cookie', o)
      .send({ enabled: true })
      .expect(200);
    const { rows } = await pool.query(
      `SELECT meta FROM audit.log WHERE tenant_id=$1 AND id > $2::bigint AND action='setting.whatsapp'`,
      [tenantId, ilkKayit],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].meta.diff).toEqual([
      { field: 'enabled', before: false, after: true },
    ]);
  });

  it('gövde kuralı: enabled boolean olmalı', async () => {
    const o = await giris(ADMIN);
    await sunucu
      .put('/api/settings/whatsapp')
      .set('Cookie', o)
      .send({ enabled: 'evet' })
      .expect(400);
  });

  it('Meta hesabı: ilk kayıtta anahtar zorunlu, geri okunmaz; denetimde anahtar yok', async () => {
    const o = await giris(ADMIN);
    const put = (b: Record<string, unknown>) =>
      sunucu
        .put('/api/settings/whatsapp')
        .set('Cookie', o)
        .send({ enabled: true, ...b });
    expect(
      (await put({ phoneNumberId: '12ab', apiVersion: 'v21' }).expect(422)).body
        .fields,
    ).toEqual({ phoneNumberId: 'format', apiVersion: 'format' });
    expect(
      (await put({ phoneNumberId: '1234567890' }).expect(422)).body.fields,
    ).toEqual({ secret: 'required' });

    const v = (
      await put({ phoneNumberId: '1234567890', token: META_ANAHTAR }).expect(
        200,
      )
    ).body;
    expect(v).toEqual({
      enabled: true,
      connected: true,
      phoneNumberId: '1234567890',
      apiVersion: 'v25.0',
      wabaId: '',
      tokenSet: true,
      tokenLast4: '1234',
      lastSuccessAt: null,
      lastErrorCode: null,
      webhook: {
        url: expect.toSatisfy(
          (u: unknown) =>
            u === null || String(u).endsWith('/api/webhook/whatsapp'),
        ),
        verifyToken: expect.stringMatching(/^[\w-]{32}$/),
        appSecretSet: false,
        appSecretLast4: null,
        lastWebhookAt: null,
      },
    });
    expect(JSON.stringify(v)).not.toContain(META_ANAHTAR);

    // Anahtarsız güncelleme: eskisi korunur
    await put({ phoneNumberId: '1234567890', apiVersion: 'v22.0' }).expect(200);
    const { rows } = await pool.query(
      `SELECT meta FROM audit.log WHERE tenant_id=$1 AND id > $2::bigint AND action='setting.whatsapp' ORDER BY id`,
      [tenantId, ilkKayit],
    );
    expect(JSON.stringify(rows)).not.toContain(META_ANAHTAR);
    expect(rows.at(-1).meta.diff).toEqual([
      { field: 'apiVersion', before: 'v25.0', after: 'v22.0' },
    ]);
  });

  it('webhook: doğrulama kodu bir kez üretilir; uygulama anahtarı şifreli, geri okunmaz, hesapsız yazılamaz', async () => {
    const o = await giris(ADMIN);
    const put = (b: Record<string, unknown>) =>
      sunucu
        .put('/api/settings/whatsapp')
        .set('Cookie', o)
        .send({ enabled: true, ...b });
    const ANAHTAR = 'abcdef0123456789abcdef0123456789';

    // Meta hesabı yokken: webhook bilgisi yok, anahtar yazılamaz
    expect(
      (await sunucu.get('/api/settings/whatsapp').set('Cookie', o)).body
        .webhook,
    ).toBeNull();
    expect((await put({ appSecret: ANAHTAR }).expect(422)).body.fields).toEqual(
      { appSecret: 'noAccount' },
    );

    const ilk = (
      await put({ phoneNumberId: '1234567890', token: META_ANAHTAR }).expect(
        200,
      )
    ).body.webhook;
    expect(
      (
        await put({ phoneNumberId: '1234567890', appSecret: 'kısa' }).expect(
          422,
        )
      ).body.fields,
    ).toEqual({ appSecret: 'format' });
    const v = (
      await put({ phoneNumberId: '1234567890', appSecret: ANAHTAR }).expect(200)
    ).body;
    expect(v.webhook).toMatchObject({
      verifyToken: ilk.verifyToken,
      appSecretSet: true,
      appSecretLast4: '6789',
    });
    expect(JSON.stringify(v)).not.toContain(ANAHTAR);

    // Kod değişmez; anahtarsız kayıt eskisini korur
    await put({ phoneNumberId: '1234567890', apiVersion: 'v22.0' }).expect(200);
    const son = (await sunucu.get('/api/settings/whatsapp').set('Cookie', o))
      .body.webhook;
    expect(son).toMatchObject({
      verifyToken: ilk.verifyToken,
      appSecretSet: true,
    });

    const { rows } = await pool.query(
      `SELECT meta FROM audit.log WHERE tenant_id=$1 AND id > $2::bigint AND action='setting.whatsapp' ORDER BY id`,
      [tenantId, ilkKayit],
    );
    expect(JSON.stringify(rows)).not.toContain(ANAHTAR);
    expect(
      rows.some((r) =>
        r.meta.diff.some((d: { field: string }) => d.field === 'appSecret'),
      ),
    ).toBe(true);
  });

  it('kuyruk kurumun Meta hesabıyla gönderir; kaydedince yeni hesap hemen devreye girer', async () => {
    const o = await giris(ADMIN);
    const mesaj: WaGonderim = {
      to: '+905551112233',
      template: { name: 'anket_davet', lang: 'tr' },
      params: [],
      ref: 'r',
      tenantId,
    };
    expect((await router.send(mesaj)).accountId).toBeNull();
    expect(kurucu.giden.at(-1)!.hesap).toBe('sahte');

    await sunucu
      .put('/api/settings/whatsapp')
      .set('Cookie', o)
      .send({ enabled: true, phoneNumberId: '1234567890', token: META_ANAHTAR })
      .expect(200);
    const s = await router.send(mesaj);
    expect(s.accountId).toMatch(/^\d+$/);
    expect(kurucu.giden.at(-1)!.hesap).toBe(`meta:1234567890:${META_ANAHTAR}`);
  });

  it('bağlantı denemesi: hesap yoksa NOT_CONFIGURED; varsa numara bilgisi; hata kodu hesaba yazılır', async () => {
    const o = await giris(ADMIN);
    const dene = () =>
      sunucu.post('/api/settings/whatsapp/test').set('Cookie', o).expect(200);
    expect((await dene()).body).toEqual({
      ok: false,
      errorCode: 'NOT_CONFIGURED',
    });

    await sunucu
      .put('/api/settings/whatsapp')
      .set('Cookie', o)
      .send({
        enabled: false,
        phoneNumberId: '1234567890',
        token: META_ANAHTAR,
      })
      .expect(200);
    expect((await dene()).body).toEqual({
      ok: true,
      phone: '+1 555 0100',
      name: 'Özbağ',
      quality: 'GREEN',
      errorCode: null,
    });
    kurucu.bilgi = { ok: false, code: 'AUTH_FAILED' };
    expect((await dene()).body).toEqual({
      ok: false,
      errorCode: 'AUTH_FAILED',
    });
    expect(
      (await sunucu.get('/api/settings/whatsapp').set('Cookie', o)).body
        .lastErrorCode,
    ).toBe('AUTH_FAILED');
    const yon = await giris(YONETICI);
    await sunucu
      .post('/api/settings/whatsapp/test')
      .set('Cookie', yon)
      .expect(403);
  });

  it('şablon onayı Meta’dan okunur: WABA kimliği yoksa bekliyor; kaydederken ve Yenile’de sorulur', async () => {
    const o = await giris(ADMIN);
    const sablon = () =>
      sunucu
        .post('/api/message-templates')
        .set('Cookie', o)
        .send({
          name: 'WA davet',
          kind: 'invite',
          channel: 'whatsapp',
          text: 'Merhaba {ad}: {link}',
          corporate: true,
          waTemplateName: 'anket_davet',
          waLang: 'tr',
        })
        .expect(201);
    kurucu.sablonlar = { 'anket_davet:tr': 'approved' };

    // Hesap var ama WABA kimliği yok: sorulamaz
    await sunucu
      .put('/api/settings/whatsapp')
      .set('Cookie', o)
      .send({ enabled: true, phoneNumberId: '1234567890', token: META_ANAHTAR })
      .expect(200);
    expect((await sablon()).body.waApproval).toBe('pending');
    expect(kurucu.sorulan).toHaveLength(0);

    await sunucu
      .put('/api/settings/whatsapp')
      .set('Cookie', o)
      .send({ enabled: true, phoneNumberId: '1234567890', wabaId: '55555' })
      .expect(200);
    const t = (await sablon()).body;
    expect(t.waApproval).toBe('approved');
    expect(kurucu.sorulan).toEqual(['55555/anket_davet/tr']);

    // Meta'da duraklatıldı → Yenile → reddedildi; kuyruk artık bu şablonla WhatsApp göndermez
    kurucu.sablonlar = { 'anket_davet:tr': 'rejected' };
    expect(
      (
        await sunucu
          .post(`/api/message-templates/${t.id}/wa-status`)
          .set('Cookie', o)
          .expect(200)
      ).body.waApproval,
    ).toBe('rejected');
    const { rows } = await pool.query(
      `SELECT wa_approval FROM dist.message_templates WHERE id = $1`,
      [t.id],
    );
    expect(rows[0].wa_approval).toBe('rejected');
  });
});
