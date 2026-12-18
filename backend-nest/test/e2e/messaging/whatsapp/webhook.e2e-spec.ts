// WhatsApp webhook: Meta doğrulaması, imza, durumların yalnız ileri gitmesi, sonradan "gitmedi" → sıradaki kanal;
// tekrar ve sıra dışı bildirim; gelen "DUR" → WhatsApp izni kapanır.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { createHmac } from 'node:crypto';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Pool } from 'pg';
import request from 'supertest';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { AppModule } from '../../../../src/app.module.js';
import { ApiExceptionFilter } from '../../../../src/common/http/api-exception.filter.js';
import { WebhookAccountService } from '../../../../src/modules/messaging/services/webhook-account.service.js';
import { MessageWorkerService } from '../../../../src/modules/messaging/services/message-worker.service.js';
import { DeliveryReportRepository } from '../../../../src/modules/messaging/repositories/delivery-report.repository.js';
import { WaveReadRepository } from '../../../../src/modules/dispatch/repositories/wave-read.repository.js';
import { ChannelAccountService } from '../../../../src/modules/messaging/services/channel-account.service.js';
import { WebhookRateLimitGuard } from '../../../../src/modules/messaging/controllers/whatsapp-webhook.controller.js';
import { PeopleCryptoService } from '../../../../src/modules/people/services/people-crypto.service.js';

const NUMARA = '7770001112';
const ANAHTAR = 'webhookE2Eanahtar0123456789abcd';
const TELEFON = '+905559998877';

let app: NestExpressApplication;
let sunucu: ReturnType<typeof request>;
let pool: Pool;
let hesaplar: WebhookAccountService;
let dalgalar: WaveReadRepository;
let isci: MessageWorkerService;
let smsRaporu: DeliveryReportRepository;
let kanalHesaplari: ChannelAccountService;
let crypto: PeopleCryptoService;
let hizSiniri: { sifirla(): void };
let tenantId: string;
let hesapId: string;
let birimId: string;
let kullaniciId: string;
let anketId: string;
let surumId: string;
let dogrulamaKodu: string;
let sayac = 0;

const q = (s: string, p: unknown[] = []) =>
  pool.query(s, p).then((r) => r.rows[0]);

/** Meta gövdesi: bir numaraya durumlar ve gelen mesajlar. */
const govde = (
  durumlar: { id: string; status: string; ts?: number; code?: number }[],
  pid = NUMARA,
) => ({
  object: 'whatsapp_business_account',
  entry: [
    {
      id: 'waba',
      changes: [
        {
          field: 'messages',
          value: {
            metadata: { phone_number_id: pid },
            statuses: durumlar.map((d) => ({
              id: d.id,
              status: d.status,
              timestamp: String(d.ts ?? Math.floor(Date.now() / 1000)),
              ...(d.code ? { errors: [{ code: d.code }] } : {}),
            })),
          },
        },
      ],
    },
  ],
});

/** Meta gövdesi: kişilerden gelen metin mesajları. */
const gelenGovde = (
  mesajlar: { from: string; metin: string }[],
  pid = NUMARA,
) => ({
  object: 'whatsapp_business_account',
  entry: [
    {
      id: 'waba',
      changes: [
        {
          field: 'messages',
          value: {
            metadata: { phone_number_id: pid },
            messages: mesajlar.map((m, i) => ({
              from: m.from,
              id: `wamid.in.${i}`,
              timestamp: String(Math.floor(Date.now() / 1000)),
              type: 'text',
              text: { body: m.metin },
            })),
          },
        },
      ],
    },
  ],
});

const imzala = (ham: string, anahtar = ANAHTAR) =>
  'sha256=' + createHmac('sha256', anahtar).update(ham).digest('hex');

const gonder = (g: unknown, imza?: string) => {
  const ham = JSON.stringify(g);
  return sunucu
    .post('/api/webhook/whatsapp')
    .set('Content-Type', 'application/json')
    .set('X-Hub-Signature-256', imza ?? imzala(ham))
    .send(ham);
};

beforeAll(async () => {
  const modul = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  app = modul.createNestApplication<NestExpressApplication>({
    logger: ['error'],
    rawBody: true,
  });
  app.setGlobalPrefix('api');
  app.useGlobalFilters(new ApiExceptionFilter());
  await app.init();
  sunucu = request(app.getHttpServer());
  hesaplar = modul.get(WebhookAccountService, { strict: false });
  dalgalar = modul.get(WaveReadRepository, { strict: false });
  isci = modul.get(MessageWorkerService, { strict: false });
  smsRaporu = modul.get(DeliveryReportRepository, { strict: false });
  kanalHesaplari = modul.get(ChannelAccountService, { strict: false });
  crypto = modul.get(PeopleCryptoService, { strict: false });
  hizSiniri = modul.get(WebhookRateLimitGuard, { strict: false });
  pool = new Pool({ connectionString: process.env.DATABASE_URL });

  tenantId = (
    await q(`INSERT INTO sys.tenants (name, slug) VALUES ('E2E WA Webhook','e2e-wa-webhook')
             ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`)
  ).id;
  const tur = (
    await q(
      `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-wh','E2E','folder')
       ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [tenantId],
    )
  ).id;
  birimId = (
    await q(
      `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
       VALUES ($1,$2,'E2E WH Kök','E2EWH','e2e_wh_kok'::ltree,0,NULL)
       ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [tenantId, tur],
    )
  ).id;
  kullaniciId =
    (
      await q(
        `SELECT id FROM iam.users WHERE tenant_id=$1 AND email='wh@e2e.local'`,
        [tenantId],
      )
    )?.id ??
    (
      await q(
        `INSERT INTO iam.users (tenant_id, name, email, password) VALUES ($1,'WH','wh@e2e.local','x') RETURNING id`,
        [tenantId],
      )
    ).id;
  anketId =
    (
      await q(
        `SELECT id FROM survey.surveys WHERE tenant_id=$1 AND title='E2E WH Anketi'`,
        [tenantId],
      )
    )?.id ??
    (
      await q(
        `INSERT INTO survey.surveys (tenant_id, title, owner_id) VALUES ($1,'E2E WH Anketi',$2) RETURNING id`,
        [tenantId, kullaniciId],
      )
    ).id;
  surumId =
    (await q(`SELECT id FROM survey.versions WHERE survey_id=$1`, [anketId]))
      ?.id ??
    (
      await q(
        `INSERT INTO survey.versions (survey_id, no) VALUES ($1,1) RETURNING id`,
        [anketId],
      )
    ).id;

  // Kurumun Meta hesabı (erişim anahtarı bu testte kullanılmaz) + webhook uygulama anahtarı
  // Önceki çalışmanın mesajları hesaba bağlı: hesap silinmez, yeniden kullanılır
  hesapId =
    (
      await q(
        `SELECT id FROM dist.channel_accounts WHERE tenant_id=$1 AND channel='whatsapp' AND is_default`,
        [tenantId],
      )
    )?.id ??
    (
      await q(
        `INSERT INTO dist.channel_accounts (tenant_id, channel, provider, credentials_enc, is_default, settings)
       VALUES ($1,'whatsapp','meta','\\x00'::bytea,true,$2::jsonb) RETURNING id`,
        [tenantId, JSON.stringify({ phoneNumberId: NUMARA })],
      )
    ).id;
  await hesaplar.anahtarKaydet(tenantId, ANAHTAR, kullaniciId);
  dogrulamaKodu = (await hesaplar.gorunumu(tenantId))!.verifyToken!;
});

afterAll(async () => {
  await pool?.end();
  await app?.close();
});

beforeEach(async () => {
  hizSiniri.sifirla();
  const w = `SELECT id FROM dist.waves WHERE tenant_id = $1`;
  const d = `SELECT id FROM dist.invitations WHERE wave_id IN (${w})`;
  await pool.query(
    `DELETE FROM dist.message_events WHERE message_id IN (SELECT id FROM dist.messages WHERE invitation_id IN (${d}))`,
    [tenantId],
  );
  await pool.query(
    `DELETE FROM dist.messages WHERE retry_of IS NOT NULL AND invitation_id IN (${d})`,
    [tenantId],
  );
  await pool.query(`DELETE FROM dist.messages WHERE invitation_id IN (${d})`, [
    tenantId,
  ]);
  await pool.query(`DELETE FROM dist.invitations WHERE wave_id IN (${w})`, [
    tenantId,
  ]);
  await pool.query(`DELETE FROM dist.waves WHERE tenant_id = $1`, [tenantId]);
  await pool.query(`DELETE FROM dist.suppressions WHERE tenant_id = $1`, [
    tenantId,
  ]);
  await pool.query(`DELETE FROM people.persons WHERE tenant_id = $1`, [
    tenantId,
  ]);
});

/** Gönderim ("Sırayla": WhatsApp → SMS) + kişi + davet + Meta'ya gitmiş bir WhatsApp mesajı. */
async function kur(telefon = TELEFON) {
  const dalga = (
    await q(
      `INSERT INTO dist.waves (tenant_id, survey_id, version_id, name, opens_at, closes_at, state, channel_order, created_by)
       VALUES ($1,$2,$3,'E2E WH',now() - interval '1 minute',now() + interval '30 days','sending','{whatsapp,sms}',$4)
       RETURNING id`,
      [tenantId, anketId, surumId, kullaniciId],
    )
  ).id;
  const kisi = (
    await q(
      `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id, phone_enc, phone_bidx, phone_last4, sms_ok, wa_ok)
       VALUES ($1,'Ayşe','Kaya',$2,$3,$4,$5,true,true) RETURNING id`,
      [
        tenantId,
        birimId,
        crypto.encryptPhone(telefon),
        crypto.phoneIndex(telefon),
        telefon.slice(-4),
      ],
    )
  ).id;
  const davet = (
    await q(
      `INSERT INTO dist.invitations (wave_id, person_id, token_hash, unit_id_snap, unit_path_snap, person_type_snap, delivery_state)
       VALUES ($1,$2,$3,$4,'e2e_wh_kok'::ltree,'employee','sent') RETURNING id`,
      [dalga, kisi, Buffer.from(`wh-${++sayac}-${Date.now()}`), birimId],
    )
  ).id;
  const wamid = `wamid.e2e.${sayac}.${Date.now()}`;
  const mesaj = (
    await q(
      `INSERT INTO dist.messages (invitation_id, kind, channel, to_bidx, idem_key, state, sent_at, provider_msg_id, channel_account_id)
       VALUES ($1,'invite','whatsapp',$2,$3,'sent',now(),$4,$5) RETURNING id`,
      [davet, crypto.phoneIndex(telefon), `invite:${davet}`, wamid, hesapId],
    )
  ).id;
  return { dalga, davet, mesaj, wamid, kisi };
}

const mesajOku = (id: string) =>
  q(`SELECT state, error_reason FROM dist.messages WHERE id=$1`, [id]);
const davetDurumu = async (id: string) =>
  (await q(`SELECT delivery_state FROM dist.invitations WHERE id=$1`, [id]))
    .delivery_state;
const olaylar = async (id: string) =>
  (
    await pool.query(
      `SELECT state FROM dist.message_events WHERE message_id=$1 ORDER BY id`,
      [id],
    )
  ).rows.map((r) => r.state);
const yedekler = async (id: string) =>
  (
    await pool.query(
      `SELECT channel, state FROM dist.messages WHERE retry_of=$1`,
      [id],
    )
  ).rows;

describe('WhatsApp webhook', () => {
  it('doğrulama: kod doğruysa challenge döner; yanlış kod / mod 403', async () => {
    const r = await sunucu
      .get('/api/webhook/whatsapp')
      .query({
        'hub.mode': 'subscribe',
        'hub.verify_token': dogrulamaKodu,
        'hub.challenge': '12345',
      })
      .expect(200);
    expect(r.text).toBe('12345');
    await sunucu
      .get('/api/webhook/whatsapp')
      .query({
        'hub.mode': 'subscribe',
        'hub.verify_token': 'yanlis',
        'hub.challenge': '1',
      })
      .expect(403);
    await sunucu
      .get('/api/webhook/whatsapp')
      .query({
        'hub.mode': 'unsubscribe',
        'hub.verify_token': dogrulamaKodu,
        'hub.challenge': '1',
      })
      .expect(403);
  });

  it('imza: yoksa / yanlış anahtarla / gövde değiştirilmişse 403, hiçbir şey yazılmaz; bozuk gövde 400', async () => {
    const { mesaj, wamid } = await kur();
    const g = govde([{ id: wamid, status: 'delivered' }]);
    await gonder(g, 'yok').expect(403);
    await gonder(g, imzala(JSON.stringify(g), 'baskaAnahtar0123456789')).expect(
      403,
    );
    // İmza başka gövdenin
    await gonder(
      g,
      imzala(JSON.stringify(govde([{ id: wamid, status: 'read' }]))),
    ).expect(403);
    expect((await mesajOku(mesaj)).state).toBe('sent');
    await sunucu
      .post('/api/webhook/whatsapp')
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', imzala('{bozuk'))
      .send('{bozuk')
      .expect(400);
  });

  it('iletildi → okundu ileri gider; geç gelen "gönderildi"/"iletildi" ve tekrar geri almaz; son bildirim yazılır', async () => {
    const { mesaj, davet, wamid } = await kur();
    await gonder(govde([{ id: wamid, status: 'delivered' }])).expect(200);
    expect((await mesajOku(mesaj)).state).toBe('delivered');
    expect(await davetDurumu(davet)).toBe('delivered');
    await gonder(govde([{ id: wamid, status: 'read' }])).expect(200);
    // Sıra dışı ve tekrar
    await gonder(
      govde([
        { id: wamid, status: 'sent' },
        { id: wamid, status: 'delivered' },
        { id: wamid, status: 'read' },
      ]),
    ).expect(200);
    // okunduktan sonra gelen "gitmedi" de geri almaz
    await gonder(govde([{ id: wamid, status: 'failed', code: 131026 }])).expect(
      200,
    );
    expect((await mesajOku(mesaj)).state).toBe('read');
    expect(await davetDurumu(davet)).toBe('read');
    expect(await olaylar(mesaj)).toEqual(['delivered', 'read']);
    expect(await yedekler(mesaj)).toEqual([]);
    expect((await hesaplar.gorunumu(tenantId))!.lastWebhookAt).not.toBeNull();
  });

  it('panel: gönderim raporunda okundu sayılır (iletildi içinde), Sistem kartına son bildirim gider', async () => {
    const { dalga, wamid } = await kur();
    await gonder(govde([{ id: wamid, status: 'read' }])).expect(200);
    const d = (await dalgalar.one(tenantId, kullaniciId, dalga))!;
    expect([d.delivered, d.read]).toEqual([1, 1]);
    const wa = (await dalgalar.byChannel(dalga)).find(
      (k) => k.channel === 'whatsapp',
    )!;
    expect([wa.sent, wa.delivered, wa.read]).toEqual([1, 1, 1]);
    const h = (await kanalHesaplari.gorunumu(tenantId, 'whatsapp'))!;
    expect(h.webhookSet).toBe(true);
    expect(h.lastWebhookAt).not.toBeNull();
  });

  it('sonradan "gitmedi" (131026): başarısız, geçici engel, SMS yedeği bir kez (tekrar bildirim ikinci SMS üretmez)', async () => {
    const { mesaj, davet, wamid } = await kur();
    const g = govde([{ id: wamid, status: 'failed', code: 131026 }]);
    await gonder(g).expect(200);
    await gonder(g).expect(200);
    expect(await mesajOku(mesaj)).toEqual({
      state: 'failed',
      error_reason: 'not_on_whatsapp',
    });
    expect(await davetDurumu(davet)).toBe('failed');
    expect(await olaylar(mesaj)).toEqual(['failed']);
    expect(await yedekler(mesaj)).toEqual([
      { channel: 'sms', state: 'queued' },
    ]);
    expect(
      (
        await q(
          `SELECT reason FROM dist.suppressions WHERE tenant_id=$1 AND channel='whatsapp'`,
          [tenantId],
        )
      ).reason,
    ).toBe('not_on_whatsapp');
  });

  it('"gitmedi" yazıldı ama yedek kuyruğa alınamadan kesildi: 500, Meta tekrarlayınca yedek bir kez oluşur', async () => {
    const { mesaj, wamid } = await kur();
    const g = govde([{ id: wamid, status: 'failed', code: 131026 }]);
    const casus = vi
      .spyOn(isci, 'sonradanBasarisiz')
      .mockRejectedValueOnce(new Error('kesinti'));
    await gonder(g).expect(500);
    casus.mockRestore();
    expect((await mesajOku(mesaj)).state).toBe('failed');
    expect(await yedekler(mesaj)).toEqual([]);
    await gonder(g).expect(200);
    await gonder(g).expect(200);
    expect(await yedekler(mesaj)).toEqual([
      { channel: 'sms', state: 'queued' },
    ]);
    expect(await olaylar(mesaj)).toEqual(['failed']);
  });

  describe('hepsine birden: davet sonucu kanalların en iyisi (bildirim sırası fark etmez)', () => {
    /** Aynı davete ayrıca Meta'ya gitmiş SMS (sağlayıcı raporu bekleniyor). */
    const hepsineBirden = async () => {
      const k = await kur();
      const dalga = (
        await q(`SELECT wave_id FROM dist.invitations WHERE id=$1`, [k.davet])
      ).wave_id;
      await q(`UPDATE dist.waves SET send_mode='all' WHERE id=$1`, [dalga]);
      const sms = (
        await q(
          `INSERT INTO dist.messages (invitation_id, kind, channel, to_bidx, idem_key, state, sent_at, provider_msg_id)
           VALUES ($1,'invite','sms',$2,$3,'sent',now(),$4) RETURNING id`,
          [
            k.davet,
            crypto.phoneIndex(TELEFON),
            `invite:${k.davet}:sms`,
            `sms-${k.wamid}`,
          ],
        )
      ).id;
      const rapor = {
        id: sms,
        provider_msg_id: `sms-${k.wamid}`,
        invitation_id: k.davet,
        account_id: hesapId,
        tenant_id: tenantId,
      };
      return { ...k, rapor };
    };

    it('önce WhatsApp "gitmedi", sonra SMS iletildi → iletildi', async () => {
      const { davet, wamid, rapor } = await hepsineBirden();
      await gonder(
        govde([{ id: wamid, status: 'failed', code: 131026 }]),
      ).expect(200);
      expect(await davetDurumu(davet)).toBe('sent'); // SMS hâlâ yolda
      await smsRaporu.yaz(rapor, 'delivered');
      expect(await davetDurumu(davet)).toBe('delivered');
    });

    it('önce SMS iletildi, sonra WhatsApp "gitmedi" → iletildi', async () => {
      const a = await hepsineBirden();
      await smsRaporu.yaz(a.rapor, 'delivered');
      await gonder(
        govde([{ id: a.wamid, status: 'failed', code: 131026 }]),
      ).expect(200);
      expect(await davetDurumu(a.davet)).toBe('delivered');
    });

    it('iki kanal da gitmedi → başarısız', async () => {
      const b = await hepsineBirden();
      await gonder(
        govde([{ id: b.wamid, status: 'failed', code: 131026 }]),
      ).expect(200);
      await smsRaporu.yaz(b.rapor, 'failed');
      expect(await davetDurumu(b.davet)).toBe('failed');
    });

    it('WhatsApp okundu, SMS sonradan gitmedi → okundu kalır', async () => {
      const { davet, wamid, rapor } = await hepsineBirden();
      await gonder(govde([{ id: wamid, status: 'read' }])).expect(200);
      await smsRaporu.yaz(rapor, 'failed');
      expect(await davetDurumu(davet)).toBe('read');
    });
  });

  it('131050 (pazarlama durduruldu): izin kapanmaz, SMS yedeği; tanınmayan kod "undelivered" ve yine yedek', async () => {
    const a = await kur();
    await gonder(
      govde([{ id: a.wamid, status: 'failed', code: 131050 }]),
    ).expect(200);
    expect((await mesajOku(a.mesaj)).error_reason).toBe('wa_blocked');
    expect(
      (await q(`SELECT wa_ok FROM people.persons WHERE id=$1`, [a.kisi])).wa_ok,
    ).toBe(true);
    expect(await yedekler(a.mesaj)).toHaveLength(1);

    const b = await kur('+905559998866');
    await gonder(
      govde([{ id: b.wamid, status: 'failed', code: 999999 }]),
    ).expect(200);
    expect((await mesajOku(b.mesaj)).error_reason).toBe('undelivered');
    expect(await yedekler(b.mesaj)).toHaveLength(1);
  });

  it('başka numaranın bildirimi ve tanınmayan mesaj kimliği yok sayılır (200)', async () => {
    const { mesaj, wamid } = await kur();
    await gonder(govde([{ id: wamid, status: 'read' }], '1231231234')).expect(
      200,
    );
    await gonder(govde([{ id: 'wamid.bilinmeyen', status: 'read' }])).expect(
      200,
    );
    expect((await mesajOku(mesaj)).state).toBe('sent');
  });

  it('gelen "DUR": izin kapanır + denetim kaydı (bir kez); başka metin, başka kurumun numarası yok sayılır', async () => {
    const { kisi } = await kur();
    const waOk = async () =>
      (await q(`SELECT wa_ok FROM people.persons WHERE id=$1`, [kisi])).wa_ok;
    const kayitlar = async () =>
      (
        await pool.query(
          `SELECT actor_id, meta FROM audit.log WHERE tenant_id=$1 AND action='person.waOptout' AND subject_id=$2`,
          [tenantId, String(kisi)],
        )
      ).rows;

    await gonder(
      gelenGovde([{ from: '905559998877', metin: 'merhaba' }]),
    ).expect(200);
    await gonder(
      gelenGovde([{ from: '905559998877', metin: 'DUR' }], '1231231234'),
    ).expect(200);
    expect(await waOk()).toBe(true);

    await gonder(
      gelenGovde([{ from: '905559998877', metin: ' iptal. ' }]),
    ).expect(200);
    await gonder(gelenGovde([{ from: '905559998877', metin: 'STOP' }])).expect(
      200,
    );
    expect(await waOk()).toBe(false);
    expect(await kayitlar()).toEqual([
      { actor_id: null, meta: { channel: 'whatsapp' } },
    ]);
    // SMS izni değişmez
    expect(
      (await q(`SELECT sms_ok FROM people.persons WHERE id=$1`, [kisi])).sms_ok,
    ).toBe(true);
  });
});
