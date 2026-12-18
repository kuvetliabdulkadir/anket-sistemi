// WhatsApp kuyruğu testlerinin ortak kurulumu: test sürücüleri, kurum verisi, yardımcılar.
// Her konu dosyası en üstte ortamiKur('<anahtar>') çağırır; anahtar kurum ve kullanıcı adlarını ayırır.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { AppModule } from '../../../../../src/app.module.js';
import {
  SMS_DRIVER,
  WHATSAPP_DRIVER,
  SmsSendError,
  WaSendError,
  type SmsGonderim,
  type WaGonderim,
} from '../../../../../src/modules/messaging/messaging.types.js';
import { MessageWorkerService } from '../../../../../src/modules/messaging/services/message-worker.service.js';
import {
  MailSendError,
  type MailGonderim,
} from '../../../../../src/modules/mail/mail.types.js';
import {
  MailDriverBuilder,
  MailService,
} from '../../../../../src/modules/mail/services/mail.service.js';
import { PeopleCryptoService } from '../../../../../src/modules/people/services/people-crypto.service.js';
import { SchedulerRepository } from '../../../../../src/modules/scheduler/repositories/scheduler.repository.js';

export const sms = {
  name: 'test',
  giden: [] as SmsGonderim[],
  hata: null as SmsSendError | null,
  async send(m: SmsGonderim) {
    if (this.hata) throw this.hata;
    this.giden.push(m);
    return { providerMsgId: `s-${this.giden.length}`, segments: 1 };
  },
};
/** Test posta sürücüsü; kapali: canlıda SMTP yok (sahte sürücü) taklidi */
export const posta = {
  name: 'test-posta',
  giden: [] as MailGonderim[],
  hata: null as MailSendError | null,
  kapali: false,
  async send(m: MailGonderim) {
    if (this.hata) throw this.hata;
    this.giden.push(m);
    return { messageId: `m-${this.giden.length}` };
  },
};
const sahtePosta = { name: 'fake', send: async () => ({ messageId: 'fake' }) };
export let postaServisi: MailService;
export const wa = {
  name: 'test-wa',
  giden: [] as WaGonderim[],
  hata: null as WaSendError | null,
  async send(m: WaGonderim) {
    if (this.hata) throw this.hata;
    this.giden.push(m);
    return { providerMsgId: `w-${this.giden.length}` };
  },
};

export let pool: Pool;
export let worker: MessageWorkerService;
export let zamanlayici: SchedulerRepository;
export let crypto: PeopleCryptoService;
export let tenantId: string;
export let birimId: string;
export let kullaniciId: string;
export let anketId: string;
export let surumId: string;
let sayac = 0;

export const q = (s: string, p: unknown[] = []) =>
  pool.query(s, p).then((r) => r.rows[0]);

let anahtar = '';

export function ortamiKur(a: string) {
  anahtar = a;
  beforeAll(async () => {
    const modul = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(SMS_DRIVER)
      .useValue(sms)
      .overrideProvider(WHATSAPP_DRIVER)
      .useValue(wa)
      .overrideProvider(MailDriverBuilder)
      .useValue({ kur: () => (posta.kapali ? sahtePosta : posta) })
      .compile();
    postaServisi = modul.get(MailService, { strict: false });
    worker = modul.get(MessageWorkerService);
    zamanlayici = modul.get(SchedulerRepository, { strict: false });
    crypto = modul.get(PeopleCryptoService, { strict: false });
    pool = new Pool({ connectionString: process.env.DATABASE_URL });

    tenantId = (
      await q(`INSERT INTO sys.tenants (name, slug) VALUES ('E2E WhatsApp ${a}','e2e-whatsapp-${a}')
               ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`)
    ).id;
    const tur = (
      await q(
        `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-wa','E2E','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).id;
    birimId = (
      await q(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,$2,'E2E WA Kök','E2EWA','e2e_wa_${a}'::ltree,0,NULL)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, tur],
      )
    ).id;
    kullaniciId =
      (
        await q(
          `SELECT id FROM iam.users WHERE tenant_id=$1 AND email='wa-${a}@e2e.local'`,
          [tenantId],
        )
      )?.id ??
      (
        await q(
          `INSERT INTO iam.users (tenant_id, name, email, password) VALUES ($1,'WA','wa-${a}@e2e.local','x') RETURNING id`,
          [tenantId],
        )
      ).id;
    anketId =
      (
        await q(
          `SELECT id FROM survey.surveys WHERE tenant_id=$1 AND title='E2E WA Anketi'`,
          [tenantId],
        )
      )?.id ??
      (
        await q(
          `INSERT INTO survey.surveys (tenant_id, title, owner_id) VALUES ($1,'E2E WA Anketi',$2) RETURNING id`,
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
  });

  afterAll(async () => {
    await pool?.end();
  });

  beforeEach(async () => {
    sms.giden = [];
    sms.hata = null;
    posta.giden = [];
    posta.hata = null;
    posta.kapali = false;
    wa.giden = [];
    wa.hata = null;
    const w = `SELECT id FROM dist.waves WHERE tenant_id = $1`;
    // retry_of önce: SMS yedeği WhatsApp mesajına bağlı
    await pool.query(
      `DELETE FROM dist.messages WHERE retry_of IS NOT NULL AND invitation_id IN (SELECT id FROM dist.invitations WHERE wave_id IN (${w}))`,
      [tenantId],
    );
    await pool.query(
      `DELETE FROM dist.messages WHERE invitation_id IN (SELECT id FROM dist.invitations WHERE wave_id IN (${w}))`,
      [tenantId],
    );
    await pool.query(`DELETE FROM dist.invitations WHERE wave_id IN (${w})`, [
      tenantId,
    ]);
    await pool.query(`DELETE FROM dist.waves WHERE tenant_id = $1`, [tenantId]);
    await pool.query(`DELETE FROM dist.suppressions WHERE tenant_id = $1`, [
      tenantId,
    ]);
    await pool.query(
      `DELETE FROM dist.message_templates WHERE tenant_id = $1`,
      [tenantId],
    );
    await pool.query(`DELETE FROM people.persons WHERE tenant_id = $1`, [
      tenantId,
    ]);
    await waAyari(true);
    // Kurumun onaylı varsayılan WhatsApp davet şablonu
    await sablon({ ad: 'anket_davet', varsayilan: true });
  });
}

export async function waAyari(acik: boolean) {
  await pool.query(
    `INSERT INTO sys.settings (tenant_id, key, value) VALUES ($1,'whatsapp.enabled',$2::jsonb)
     ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value`,
    [tenantId, JSON.stringify(acik)],
  );
}

export async function sablon(o: {
  ad: string;
  varsayilan?: boolean;
  onay?: string;
  dil?: string;
}): Promise<string> {
  return (
    await q(
      `INSERT INTO dist.message_templates (tenant_id, channel, kind, name, body, is_default, wa_template_name, wa_approval, wa_lang)
       VALUES ($1,'whatsapp','invite',$2,'-',$3,$2,$4,$5) RETURNING id`,
      [
        tenantId,
        o.ad,
        o.varsayilan ?? false,
        o.onay ?? 'approved',
        o.dil ?? 'tr',
      ],
    )
  ).id;
}

/** Gönderim + kişi + davet; `kuyruk` false değilse kuyrukta bir mesaj (kanal politikadan). */
export async function kur(
  o: {
    politika?: string;
    waOk?: boolean;
    smsOk?: boolean;
    telefon?: string;
    sablonId?: string | null;
    durum?: string;
    kuyruk?: boolean;
    /** aynı numarayla ikinci gönderim: kişi yeniden kullanılır (numara kurumda tekil) */
    kisiId?: string;
    /** gönderim modu (053): sequential (varsayılan) / all */
    mod?: 'sequential' | 'all';
    /** kişinin e-postası (şifreli + kör indeks) ve e-posta izni */
    eposta?: string;
    epostaOk?: boolean;
  } = {},
) {
  const telefon = o.telefon ?? '+905551112233';
  const politika = o.politika ?? 'whatsapp_sms_fallback';
  const dalga = (
    await q(
      // Eski kural adları (politika) 053'teki kanal sırasına çevrilir
      `INSERT INTO dist.waves (tenant_id, survey_id, version_id, name, opens_at, closes_at, state, channel_order, invite_template_id, created_by)
       VALUES ($1,$2,$3,'E2E WA',now() - interval '1 minute',now() + interval '30 days',$4,
               CASE $5::text WHEN 'whatsapp' THEN '{whatsapp}'::text[]
                             WHEN 'whatsapp_sms_fallback' THEN '{whatsapp,sms}'::text[]
                             WHEN 'sms_whatsapp' THEN '{sms,whatsapp}'::text[]
                             WHEN 'sms_email' THEN '{sms,email}'::text[]
                             WHEN 'email_sms' THEN '{email,sms}'::text[]
                             WHEN 'email' THEN '{email}'::text[] ELSE '{sms}'::text[] END,
               $6,$7) RETURNING id`,
      [
        tenantId,
        anketId,
        surumId,
        o.durum ?? 'sending',
        politika,
        o.sablonId ?? null,
        kullaniciId,
      ],
    )
  ).id;
  if (o.mod)
    await q(`UPDATE dist.waves SET send_mode=$2 WHERE id=$1`, [dalga, o.mod]);
  const kisi =
    o.kisiId ??
    (
      await q(
        `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id, phone_enc, phone_bidx, phone_last4, sms_ok, wa_ok)
       VALUES ($1,'Ayşe','Kaya',$2,$3,$4,$5,$6,$7) RETURNING id`,
        [
          tenantId,
          birimId,
          crypto.encryptPhone(telefon),
          crypto.phoneIndex(telefon),
          telefon.slice(-4),
          o.smsOk ?? true,
          o.waOk ?? true,
        ],
      )
    ).id;
  if (o.eposta !== undefined || o.epostaOk !== undefined) {
    const e = o.eposta ? crypto.emailWrite(o.eposta) : null;
    await q(
      `UPDATE people.persons SET email_enc=$2, email_bidx=$3, email_ok=$4 WHERE id=$1`,
      [kisi, e?.enc ?? null, e?.bidx ?? null, o.epostaOk ?? true],
    );
  }
  const davet = (
    await q(
      `INSERT INTO dist.invitations (wave_id, person_id, token_hash, unit_id_snap, unit_path_snap, person_type_snap)
       VALUES ($1,$2,$3,$4,'e2e_wa_${anahtar}'::ltree,'employee') RETURNING id`,
      [dalga, kisi, Buffer.from(`wa-yer-${++sayac}-${Date.now()}`), birimId],
    )
  ).id;
  let mesaj: string | null = null;
  if (o.kuyruk !== false) {
    mesaj = (
      await q(
        `INSERT INTO dist.messages (invitation_id, kind, channel, to_bidx, idem_key)
         VALUES ($1,'invite',$2,$3,$4) RETURNING id`,
        [
          davet,
          // sıranın ilk kanalı
          {
            sms: 'sms',
            sms_whatsapp: 'sms',
            sms_email: 'sms',
            email_sms: 'email',
            email: 'email',
          }[politika] ?? 'whatsapp',
          politika.startsWith('email') && o.eposta
            ? crypto.emailIndex(o.eposta)
            : crypto.phoneIndex(telefon),
          `invite:${davet}`,
        ],
      )
    ).id;
  }
  return { dalga, davet, mesaj: mesaj!, telefon, kisi };
}

export const mesajOku = (id: string) =>
  q(`SELECT * FROM dist.messages WHERE id=$1`, [id]);
