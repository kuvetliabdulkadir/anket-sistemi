// WhatsApp webhook testlerinin ortak kurulumu: uygulama, kurum, Meta hesabı ve yardımcılar.
// Her konu dosyası en üstte ortamiKur('<anahtar>', '<numara>') çağırır; anahtar kurumu, numara Meta numara kimliğini ayırır.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { createHmac } from 'node:crypto';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { AppModule } from '../../../../../src/app.module.js';
import { ApiExceptionFilter } from '../../../../../src/common/http/api-exception.filter.js';
import { WebhookAccountService } from '../../../../../src/modules/messaging/services/webhook-account.service.js';
import { MessageWorkerService } from '../../../../../src/modules/messaging/services/message-worker.service.js';
import { DeliveryReportRepository } from '../../../../../src/modules/messaging/repositories/delivery-report.repository.js';
import { WaveReadRepository } from '../../../../../src/modules/dispatch/repositories/wave-read.repository.js';
import { ChannelAccountService } from '../../../../../src/modules/messaging/services/channel-account.service.js';
import { WebhookRateLimitGuard } from '../../../../../src/modules/messaging/controllers/whatsapp-webhook.controller.js';
import { PeopleCryptoService } from '../../../../../src/modules/people/services/people-crypto.service.js';

export const ANAHTAR = 'webhookE2Eanahtar0123456789abcd';
export const TELEFON = '+905559998877';

/** Bu dosyanın Meta numara kimliği (kurumlar arası tekil). */
export let NUMARA: string;

let app: NestExpressApplication;
export let sunucu: ReturnType<typeof request>;
export let pool: Pool;
export let hesaplar: WebhookAccountService;
export let dalgalar: WaveReadRepository;
export let isci: MessageWorkerService;
export let smsRaporu: DeliveryReportRepository;
export let kanalHesaplari: ChannelAccountService;
export let crypto: PeopleCryptoService;
let hizSiniri: { sifirla(): void };
export let tenantId: string;
export let hesapId: string;
export let birimId: string;
export let kullaniciId: string;
export let anketId: string;
export let surumId: string;
export let dogrulamaKodu: string;
let sayac = 0;
let kokYolu: string;

export const q = (s: string, p: unknown[] = []) =>
  pool.query(s, p).then((r) => r.rows[0]);

/** Meta gövdesi: bir numaraya durumlar ve gelen mesajlar. */
export const govde = (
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
export const gelenGovde = (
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

export const imzala = (ham: string, anahtar = ANAHTAR) =>
  'sha256=' + createHmac('sha256', anahtar).update(ham).digest('hex');

export const gonder = (g: unknown, imza?: string) => {
  const ham = JSON.stringify(g);
  return sunucu
    .post('/api/webhook/whatsapp')
    .set('Content-Type', 'application/json')
    .set('X-Hub-Signature-256', imza ?? imzala(ham))
    .send(ham);
};

export function ortamiKur(anahtarAd: string, numara: string) {
  NUMARA = numara;
  kokYolu = `e2e_wh_kok_${anahtarAd}`;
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
      await q(`INSERT INTO sys.tenants (name, slug) VALUES ('E2E WA Webhook','e2e-wa-webhook-${anahtarAd}')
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
       VALUES ($1,$2,'E2E WH Kök','E2EWH','${kokYolu}'::ltree,0,NULL)
       ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, tur],
      )
    ).id;
    kullaniciId =
      (
        await q(
          `SELECT id FROM iam.users WHERE tenant_id=$1 AND email='wh-${anahtarAd}@e2e.local'`,
          [tenantId],
        )
      )?.id ??
      (
        await q(
          `INSERT INTO iam.users (tenant_id, name, email, password) VALUES ($1,'WH','wh-${anahtarAd}@e2e.local','x') RETURNING id`,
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
    await pool.query(
      `DELETE FROM dist.messages WHERE invitation_id IN (${d})`,
      [tenantId],
    );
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
}

/** Gönderim ("Sırayla": WhatsApp → SMS) + kişi + davet + Meta'ya gitmiş bir WhatsApp mesajı. */
export async function kur(telefon = TELEFON) {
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
       VALUES ($1,$2,$3,$4,'${kokYolu}'::ltree,'employee','sent') RETURNING id`,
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

export const mesajOku = (id: string) =>
  q(`SELECT state, error_reason FROM dist.messages WHERE id=$1`, [id]);
export const davetDurumu = async (id: string) =>
  (await q(`SELECT delivery_state FROM dist.invitations WHERE id=$1`, [id]))
    .delivery_state;
export const olaylar = async (id: string) =>
  (
    await pool.query(
      `SELECT state FROM dist.message_events WHERE message_id=$1 ORDER BY id`,
      [id],
    )
  ).rows.map((r) => r.state);
export const yedekler = async (id: string) =>
  (
    await pool.query(
      `SELECT channel, state FROM dist.messages WHERE retry_of=$1`,
      [id],
    )
  ).rows;
