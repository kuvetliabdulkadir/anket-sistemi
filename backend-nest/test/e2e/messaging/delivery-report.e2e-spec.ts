// İletildi raporu (Faz 5 / 5.5, K3, göç 046): zamanlayıcı sağlayıcıya sorar, sonuç davete yazılır.
// Gerçek sağlayıcıya gidilmez: SmsDriverBuilder yerine istenen raporu dönen test kurucusu takılır.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../../../src/app.module.js';
import { ChannelAccountService } from '../../../src/modules/messaging/services/channel-account.service.js';
import { DeliveryReportService } from '../../../src/modules/messaging/services/delivery-report.service.js';
import {
  SmsDriverBuilder,
  type SmsHesabi,
} from '../../../src/modules/messaging/services/sms-driver.builder.js';
import { SchedulerService } from '../../../src/modules/scheduler/services/scheduler.service.js';

/** Sağlayıcının mesaj kimliğine göre vereceği rapor; sorulanları tutar. */
const kurucu = {
  raporlar: new Map<string, 'delivered' | 'failed' | null>(),
  sorulan: [] as string[],
  ortamHesabi(): SmsHesabi {
    return {
      provider: 'log',
      settings: { apiUrl: '', username: '', sender: 'ANKET', lowBalanceAt: 0 },
      secret: '',
    };
  },
  kur(h: SmsHesabi) {
    return {
      surucu: {
        name: 'test',
        send: async () => ({ providerMsgId: 'x', segments: 1 }),
      },
      bakiye: null,
      rapor:
        h.provider === 'log'
          ? null
          : async (id: string) => {
              this.sorulan.push(id);
              return this.raporlar.get(id) ?? null;
            },
    };
  },
};

let pool: Pool;
let rapor: DeliveryReportService;
let zaman: SchedulerService;
let hesaplar: ChannelAccountService;
let tenantId: string;
let userId: string;
let birimId: string;
let dalgaId: string;
let hesapId: string;
let sayac = 0;

const q = (s: string, p: unknown[] = []) =>
  pool.query(s, p).then((r) => r.rows[0]);

beforeAll(async () => {
  const modul = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(SmsDriverBuilder)
    .useValue(kurucu)
    .compile();
  rapor = modul.get(DeliveryReportService, { strict: false });
  zaman = modul.get(SchedulerService, { strict: false });
  hesaplar = modul.get(ChannelAccountService, { strict: false });
  pool = new Pool({ connectionString: process.env.DATABASE_URL });

  tenantId = (
    await q(`INSERT INTO sys.tenants (name, slug) VALUES ('E2E Rapor','e2e-delivery-report')
             ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`)
  ).id;
  const tur = (
    await q(
      `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-dr','E2E','folder')
       ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [tenantId],
    )
  ).id;
  birimId = (
    await q(
      `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
       VALUES ($1,$2,'E2E Rapor Kök','E2EDR','e2e_dr_kok'::ltree,0,NULL)
       ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [tenantId, tur],
    )
  ).id;
  userId = (
    await q(
      `INSERT INTO iam.users (tenant_id, name, email, password) VALUES ($1,'Rapor','e2e-dr@ozbag.local','x')
       ON CONFLICT (tenant_id, lower(email)) WHERE email IS NOT NULL DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [tenantId],
    )
  ).id;
});

beforeEach(async () => {
  const w = `SELECT id FROM dist.waves WHERE tenant_id = $1`;
  const m = `SELECT id FROM dist.messages WHERE invitation_id IN (SELECT id FROM dist.invitations WHERE wave_id IN (${w}))`;
  await pool.query(
    `DELETE FROM dist.message_events WHERE message_id IN (${m})`,
    [tenantId],
  );
  await pool.query(`DELETE FROM dist.messages WHERE id IN (${m})`, [tenantId]);
  await pool.query(`DELETE FROM dist.invitations WHERE wave_id IN (${w})`, [
    tenantId,
  ]);
  await pool.query(`DELETE FROM dist.waves WHERE tenant_id = $1`, [tenantId]);
  await pool.query(`DELETE FROM people.persons WHERE tenant_id = $1`, [
    tenantId,
  ]);
  await pool.query(
    `DELETE FROM survey.versions WHERE survey_id IN (SELECT id FROM survey.surveys WHERE tenant_id = $1)`,
    [tenantId],
  );
  await pool.query(`DELETE FROM survey.surveys WHERE tenant_id = $1`, [
    tenantId,
  ]);
  await pool.query(`DELETE FROM dist.channel_accounts WHERE tenant_id = $1`, [
    tenantId,
  ]);
  kurucu.raporlar.clear();
  kurucu.sorulan = [];

  await hesaplar.kaydet({
    tenantId,
    kanal: 'sms',
    provider: 'iletimerkezi',
    settings: {
      apiUrl: 'https://api.iletimerkezi.com/v1',
      username: 'k',
      sender: 'OZBAG',
      lowBalanceAt: 0,
    },
    secret: 'rapor-anahtari-12345678',
    userId,
  });
  hesapId = (await hesaplar.acik(tenantId, 'sms'))!.id;
  const anket = (
    await q(
      `INSERT INTO survey.surveys (tenant_id, title, owner_id) VALUES ($1,'E2E Rapor',$2) RETURNING id`,
      [tenantId, userId],
    )
  ).id;
  const surum = (
    await q(
      `INSERT INTO survey.versions (survey_id, no) VALUES ($1,1) RETURNING id`,
      [anket],
    )
  ).id;
  dalgaId = (
    await q(
      `INSERT INTO dist.waves (tenant_id, survey_id, version_id, name, opens_at, closes_at, state, created_by)
       VALUES ($1,$2,$3,'E2E',now(),now() + interval '7 days','sending',$4) RETURNING id`,
      [tenantId, anket, surum, userId],
    )
  ).id;
});

afterAll(async () => {
  await pool?.end();
});

/** Gönderilmiş bir davet mesajı kurar. */
async function gonderilmis(
  o: { msgId?: string; hesap?: string | null; once?: string } = {},
) {
  const kisi = (
    await q(
      `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id) VALUES ($1,'Ayşe','Kaya',$2) RETURNING id`,
      [tenantId, birimId],
    )
  ).id;
  const davet = (
    await q(
      `INSERT INTO dist.invitations (wave_id, person_id, token_hash, unit_id_snap, unit_path_snap, person_type_snap, delivery_state)
       VALUES ($1,$2,$3,$4,'e2e_dr_kok'::ltree,'employee','sent') RETURNING id`,
      [dalgaId, kisi, Buffer.from(`dr-${++sayac}-${Date.now()}`), birimId],
    )
  ).id;
  const msgId = o.msgId ?? `im-${sayac}`;
  const mesaj = (
    await q(
      `INSERT INTO dist.messages (invitation_id, kind, channel, to_bidx, idem_key, state, sent_at, provider_msg_id, channel_account_id)
       VALUES ($1,'invite','sms','\\x01',$2,'sent', now() - $3::interval, $4, $5) RETURNING id`,
      [
        davet,
        `dr-${davet}`,
        o.once ?? '1 minute',
        msgId,
        o.hesap === undefined ? hesapId : o.hesap,
      ],
    )
  ).id;
  return { davet, mesaj, msgId };
}

const durum = async (d: { davet: string; mesaj: string }) => ({
  mesaj: await q(`SELECT state, error_reason FROM dist.messages WHERE id=$1`, [
    d.mesaj,
  ]),
  davet: (
    await q(`SELECT delivery_state FROM dist.invitations WHERE id=$1`, [
      d.davet,
    ])
  ).delivery_state,
  olay: (
    await pool.query(
      `SELECT state FROM dist.message_events WHERE message_id=$1`,
      [d.mesaj],
    )
  ).rows.map((r) => r.state),
});

describe('iletildi raporu (5.5)', () => {
  it('iletildi: mesaj, olay kaydı ve davet "iletildi" olur', async () => {
    const d = await gonderilmis();
    kurucu.raporlar.set(d.msgId, 'delivered');
    expect(await rapor.tur(100, tenantId)).toEqual({
      asked: 1,
      delivered: 1,
      undelivered: 0,
    });
    expect(await durum(d)).toEqual({
      mesaj: { state: 'delivered', error_reason: null },
      davet: 'delivered',
      olay: ['delivered'],
    });
  });

  it('iletilemedi: mesaj ve davet başarısız, sebep "undelivered"', async () => {
    const d = await gonderilmis();
    kurucu.raporlar.set(d.msgId, 'failed');
    expect((await rapor.tur(100, tenantId)).undelivered).toBe(1);
    expect(await durum(d)).toEqual({
      mesaj: { state: 'failed', error_reason: 'undelivered' },
      davet: 'failed',
      olay: ['failed'],
    });
  });

  it('sonuç belli değilse "gönderildi" kalır; 5 dk dolmadan yeniden sorulmaz', async () => {
    const d = await gonderilmis();
    await rapor.tur(100, tenantId);
    await rapor.tur(100, tenantId);
    expect(kurucu.sorulan).toEqual([d.msgId]);
    expect((await durum(d)).davet).toBe('sent');

    await pool.query(
      `UPDATE dist.messages SET report_checked_at = now() - interval '6 minutes' WHERE id=$1`,
      [d.mesaj],
    );
    kurucu.raporlar.set(d.msgId, 'delivered');
    await rapor.tur(100, tenantId);
    expect(kurucu.sorulan).toEqual([d.msgId, d.msgId]);
    expect((await durum(d)).davet).toBe('delivered');
  });

  it('sorulmayanlar: 48 saatten eski, sahte sürücüyle giden, tekrar sipariş (dup-)', async () => {
    await gonderilmis({ once: '49 hours' });
    await gonderilmis({ hesap: null });
    await gonderilmis({ msgId: 'dup-e2e-1' });
    expect((await rapor.tur(100, tenantId)).asked).toBe(0);
    expect(kurucu.sorulan).toEqual([]);
  });

  it('iletildi bilgisi geriye düşmez: davetin öteki kanalı okunduysa SMS raporu onu indirmez', async () => {
    const d = await gonderilmis();
    // Aynı davetin WhatsApp mesajı okundu (davet sonucu kanalların en iyisi)
    await pool.query(
      `INSERT INTO dist.messages (invitation_id, kind, channel, to_bidx, idem_key, state, sent_at)
       VALUES ($1,'invite','whatsapp','\\x01',$2,'read',now())`,
      [d.davet, `dr-${d.davet}:whatsapp`],
    );
    await pool.query(
      `UPDATE dist.invitations SET delivery_state = 'read' WHERE id=$1`,
      [d.davet],
    );
    kurucu.raporlar.set(d.msgId, 'delivered');
    await rapor.tur(100, tenantId);
    expect((await durum(d)).davet).toBe('read');
  });

  it('zamanlayıcı turu raporu da sorar', async () => {
    const d = await gonderilmis();
    kurucu.raporlar.set(d.msgId, 'delivered');
    expect(await zaman.tick(new Date(), tenantId)).toMatchObject({
      delivered: 1,
      undelivered: 0,
    });
  });
});
