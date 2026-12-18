// WhatsApp kuyruğu uçtan uca (Faz 5 / 5.9b): kanal seçimi, SMS'e düşme, 90 günlük engel.
// Gerçek veritabanı; SMS ve WhatsApp sürücüleri yerine gelenleri kaydeden test sürücüleri.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { AppModule } from '../../../src/app.module.js';
import {
  SMS_DRIVER,
  WHATSAPP_DRIVER,
  SmsSendError,
  WaSendError,
  type SmsGonderim,
  type WaGonderim,
} from '../../../src/modules/messaging/messaging.types.js';
import { MessageWorkerService } from '../../../src/modules/messaging/services/message-worker.service.js';
import {
  MailSendError,
  type MailGonderim,
} from '../../../src/modules/mail/mail.types.js';
import {
  MailDriverBuilder,
  MailService,
} from '../../../src/modules/mail/services/mail.service.js';
import { PeopleCryptoService } from '../../../src/modules/people/services/people-crypto.service.js';
import { SchedulerRepository } from '../../../src/modules/scheduler/repositories/scheduler.repository.js';

const sms = {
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
const posta = {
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
let postaServisi: MailService;
const wa = {
  name: 'test-wa',
  giden: [] as WaGonderim[],
  hata: null as WaSendError | null,
  async send(m: WaGonderim) {
    if (this.hata) throw this.hata;
    this.giden.push(m);
    return { providerMsgId: `w-${this.giden.length}` };
  },
};

let pool: Pool;
let worker: MessageWorkerService;
let zamanlayici: SchedulerRepository;
let crypto: PeopleCryptoService;
let tenantId: string;
let birimId: string;
let kullaniciId: string;
let anketId: string;
let surumId: string;
let sayac = 0;

const q = (s: string, p: unknown[] = []) =>
  pool.query(s, p).then((r) => r.rows[0]);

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
    await q(`INSERT INTO sys.tenants (name, slug) VALUES ('E2E WhatsApp','e2e-whatsapp')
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
       VALUES ($1,$2,'E2E WA Kök','E2EWA','e2e_wa_kok'::ltree,0,NULL)
       ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [tenantId, tur],
    )
  ).id;
  kullaniciId =
    (
      await q(
        `SELECT id FROM iam.users WHERE tenant_id=$1 AND email='wa@e2e.local'`,
        [tenantId],
      )
    )?.id ??
    (
      await q(
        `INSERT INTO iam.users (tenant_id, name, email, password) VALUES ($1,'WA','wa@e2e.local','x') RETURNING id`,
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
  await pool.query(`DELETE FROM dist.message_templates WHERE tenant_id = $1`, [
    tenantId,
  ]);
  await pool.query(`DELETE FROM people.persons WHERE tenant_id = $1`, [
    tenantId,
  ]);
  await waAyari(true);
  // Kurumun onaylı varsayılan WhatsApp davet şablonu
  await sablon({ ad: 'anket_davet', varsayilan: true });
});

async function waAyari(acik: boolean) {
  await pool.query(
    `INSERT INTO sys.settings (tenant_id, key, value) VALUES ($1,'whatsapp.enabled',$2::jsonb)
     ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value`,
    [tenantId, JSON.stringify(acik)],
  );
}

async function sablon(o: {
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
async function kur(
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
       VALUES ($1,$2,$3,$4,'e2e_wa_kok'::ltree,'employee') RETURNING id`,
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

const mesajOku = (id: string) =>
  q(`SELECT * FROM dist.messages WHERE id=$1`, [id]);

describe('WhatsApp kuyruğu', () => {
  it.each(['sms', 'email'])('yalnız %s seçildiyse hata diğer kanalı açmaz', async (politika) => {
    const { davet } = await kur({ politika, eposta: 'uygun@ornek.com' });
    if (politika === 'sms') sms.hata = new SmsSendError('operator_rejected', false);
    else posta.hata = new MailSendError('SEND_FAILED');
    await worker.processBatch(50, tenantId);
    await worker.processBatch(50, tenantId);
    const { rows } = await pool.query('SELECT channel, state FROM dist.messages WHERE invitation_id=$1', [davet]);
    expect(rows).toEqual([{ channel: politika, state: 'failed' }]);
    expect(posta.giden).toHaveLength(0);
    expect(sms.giden).toHaveLength(0);
  });

  it.each([
    [undefined, 'temporary'], ['AUTH_FAILED', 'sms_auth_failed'], ['NO_BALANCE', 'sms_no_balance'],
  ] as const)('SMS hatasında (%s) ilk denemeden sonra tek e-posta gönderilir', async (kod, sebep) => {
    const { mesaj, davet } = await kur({ politika: 'sms_email', eposta: 'yedek@ornek.com' });
    sms.hata = new SmsSendError('temporary', true, kod);
    await worker.processBatch(50, tenantId);
    expect(await mesajOku(mesaj)).toMatchObject({ state: 'failed', attempts: 1, error_reason: sebep });
    expect(await q('SELECT delivery_state FROM dist.invitations WHERE id=$1', [davet])).toMatchObject({ delivery_state: 'queued' });
    await worker.processBatch(50, tenantId);
    await worker.processBatch(50, tenantId);
    expect(posta.giden.map(x => x.to)).toEqual(['yedek@ornek.com']);
    expect(await q('SELECT channel, state FROM dist.messages WHERE retry_of=$1', [mesaj])).toMatchObject({ channel: 'email', state: 'sent' });
    expect(await q('SELECT delivery_state FROM dist.invitations WHERE id=$1', [davet])).toMatchObject({ delivery_state: 'sent' });
  });

  it('SMS hesap hatası ve atlanan e-postanın nedeni birlikte saklanır', async () => {
    const { mesaj } = await kur({ politika: 'sms_email', eposta: 'yedek@ornek.com', epostaOk: false });
    sms.hata = new SmsSendError('temporary', true, 'AUTH_FAILED');
    await worker.processBatch(50, tenantId);
    expect(await mesajOku(mesaj)).toMatchObject({
      state: 'failed', attempts: 1, error_reason: 'sms_auth_failed', error_code: 'email_skipped:no_consent',
    });
    expect(posta.giden).toHaveLength(0);
  });

  it.each(['izinsiz', 'engelli', 'hepsi'])('SMS hatası fazladan e-posta oluşturmaz (%s)', async (mod) => {
    const eposta = 'yedek@ornek.com';
    const { mesaj, dalga } = await kur({ politika: 'sms_email', eposta, epostaOk: mod !== 'izinsiz' });
    if (mod === 'hepsi') await pool.query("UPDATE dist.waves SET send_mode='all' WHERE id=$1", [dalga]);
    if (mod === 'engelli') await pool.query(
      "INSERT INTO dist.suppressions (tenant_id,channel,to_bidx,reason) VALUES ($1,'email',$2,'invalid_email')",
      [tenantId, crypto.emailIndex(eposta)],
    );
    sms.hata = new SmsSendError('temporary', true);
    expect((await worker.processBatch(50, tenantId)).retried).toBe(1);
    expect(await mesajOku(mesaj)).toMatchObject({ state: 'queued', attempts: 1 });
    expect((await pool.query('SELECT id FROM dist.messages WHERE retry_of=$1', [mesaj])).rows).toHaveLength(0);
  });

  it('her şey tamamsa WhatsApp gider: onaylı şablon, dil, sıralı değişkenler; parça sayısı yok', async () => {
    const { mesaj, davet } = await kur();
    expect(await worker.processBatch(50, tenantId)).toEqual({
      sent: 1,
      failed: 0,
      retried: 0,
      dropped: 0,
    });
    expect(sms.giden).toHaveLength(0);
    const g = wa.giden[0]!;
    expect(g.to).toBe('+905551112233');
    expect(g.template).toEqual({ name: 'anket_davet', lang: 'tr' });
    expect(g.params.slice(0, 2)).toEqual(['Ayşe', 'E2E WA Anketi']);
    expect(g.params[2]).toMatch(/^http/);
    const m = await mesajOku(mesaj);
    expect(m).toMatchObject({
      state: 'sent',
      channel: 'whatsapp',
      segments: null,
    });
    expect(
      (
        await q(`SELECT delivery_state FROM dist.invitations WHERE id=$1`, [
          davet,
        ])
      ).delivery_state,
    ).toBe('sent');
  });

  it('üretimde Meta hesabı yoksa WhatsApp kullanılmaz (sahte sürücüde kaybolmasın) → SMS', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    try {
      const { mesaj } = await kur();
      await worker.processBatch(50, tenantId);
      expect(wa.giden).toHaveLength(0);
      expect((await mesajOku(mesaj)).channel).toBe('sms');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('gönderimin kendi WhatsApp şablonu varsayılandan önce gelir', async () => {
    const id = await sablon({ ad: 'ozel_davet', dil: 'en_US' });
    await kur({ sablonId: id });
    await worker.processBatch(50, tenantId);
    expect(wa.giden[0]!.template).toEqual({
      name: 'ozel_davet',
      lang: 'en_US',
    });
  });

  it.each([
    ['WhatsApp ayarı kapalı', async () => waAyari(false), {}],
    ['kişide WhatsApp izni yok', async () => {}, { waOk: false }],
    [
      'onaylı şablon yok',
      async () => {
        await pool.query(
          `UPDATE dist.message_templates SET wa_approval='pending' WHERE tenant_id=$1`,
          [tenantId],
        );
      },
      {},
    ],
  ] as const)(
    '%s: önce-WhatsApp kuralında aynı mesaj SMS’e çevrilir',
    async (_ad, hazirla, kisi) => {
      await hazirla();
      const { mesaj } = await kur(kisi);
      expect((await worker.processBatch(50, tenantId)).sent).toBe(1);
      expect(wa.giden).toHaveLength(0);
      expect(sms.giden).toHaveLength(1);
      expect(await mesajOku(mesaj)).toMatchObject({
        state: 'sent',
        channel: 'sms',
        segments: 1,
      });
    },
  );

  it('yalnız WhatsApp kuralında izin yoksa mesaj gitmez (no_consent), SMS denenmez', async () => {
    const { mesaj } = await kur({ politika: 'whatsapp', waOk: false });
    expect((await worker.processBatch(50, tenantId)).failed).toBe(1);
    expect(sms.giden).toHaveLength(0);
    expect(wa.giden).toHaveLength(0);
    expect((await mesajOku(mesaj)).error_reason).toBe('no_consent');
  });

  it('işçi mesajı aldıktan sonra gelen DUR: WhatsApp gitmez, sıradaki kanal (SMS) gider', async () => {
    const { mesaj, kisi } = await kur();
    // Tur başladı (izin açık okundu), mesaj işlenmeden önce kişi DUR yazdı
    const depo = (worker as unknown as { repo: { claim: (...a: unknown[]) => Promise<unknown> } }).repo;
    const asil = depo.claim.bind(depo);
    const casus = vi.spyOn(depo, 'claim').mockImplementationOnce(async (...a: unknown[]) => {
      const alinan = await asil(...a);
      await q(`UPDATE people.persons SET wa_ok=false WHERE id=$1`, [kisi]);
      return alinan;
    });
    await worker.processBatch(50, tenantId);
    casus.mockRestore();
    expect(wa.giden).toHaveLength(0);
    expect(sms.giden).toHaveLength(1);
    expect(await mesajOku(mesaj)).toMatchObject({ channel: 'sms', state: 'sent' });
  });

  it('WhatsApp’ta yok → 14 gün engel + SMS yedeği (retry_of); sonraki gönderim doğrudan SMS', async () => {
    const ilk = await kur();
    wa.hata = new WaSendError('not_on_whatsapp', false);
    expect((await worker.processBatch(50, tenantId)).failed).toBe(1);
    expect(await mesajOku(ilk.mesaj)).toMatchObject({
      state: 'failed',
      error_reason: 'not_on_whatsapp',
    });
    const engel = await q(
      `SELECT reason, expires_at FROM dist.suppressions WHERE tenant_id=$1 AND channel='whatsapp'`,
      [tenantId],
    );
    expect(engel.reason).toBe('not_on_whatsapp');
    const gun =
      (new Date(engel.expires_at).getTime() - Date.now()) / 86_400_000;
    expect(gun).toBeGreaterThan(13.9);
    expect(gun).toBeLessThan(14.1);

    // Yedek SMS sıradaki turda gider; davet "gönderildi" olur
    expect((await worker.processBatch(50, tenantId)).sent).toBe(1);
    const yedek = await q(`SELECT * FROM dist.messages WHERE retry_of=$1`, [
      ilk.mesaj,
    ]);
    expect(yedek).toMatchObject({ channel: 'sms', state: 'sent' });
    expect(
      (
        await q(`SELECT delivery_state FROM dist.invitations WHERE id=$1`, [
          ilk.davet,
        ])
      ).delivery_state,
    ).toBe('sent');

    // Aynı numaraya yeni gönderim: WhatsApp hiç denenmez
    wa.hata = null;
    sms.giden = [];
    await kur({ telefon: ilk.telefon, kisiId: ilk.kisi });
    await worker.processBatch(50, tenantId);
    expect(wa.giden).toHaveLength(0);
    expect(sms.giden).toHaveLength(1);
  });

  it('yalnız WhatsApp kuralında: WhatsApp’ta yok → başarısız, yedek yok; engelliyken sebep not_on_whatsapp', async () => {
    const ilk = await kur({ politika: 'whatsapp' });
    wa.hata = new WaSendError('not_on_whatsapp', false);
    await worker.processBatch(50, tenantId);
    expect(
      (
        await q(
          `SELECT count(*)::int AS n FROM dist.messages WHERE retry_of=$1`,
          [ilk.mesaj],
        )
      ).n,
    ).toBe(0);

    wa.hata = null;
    const ikinci = await kur({
      politika: 'whatsapp',
      telefon: ilk.telefon,
      kisiId: ilk.kisi,
    });
    await worker.processBatch(50, tenantId);
    expect(wa.giden).toHaveLength(0);
    expect((await mesajOku(ikinci.mesaj)).error_reason).toBe('not_on_whatsapp');
  });

  it('süresi dolan engel WhatsApp’ı yeniden açar', async () => {
    const ilk = await kur();
    await pool.query(
      `INSERT INTO dist.suppressions (tenant_id, channel, to_bidx, reason, expires_at)
       VALUES ($1,'whatsapp',$2,'not_on_whatsapp', now() - interval '1 day')`,
      [tenantId, crypto.phoneIndex(ilk.telefon)],
    );
    await worker.processBatch(50, tenantId);
    expect(wa.giden).toHaveLength(1);
  });

  it('SMS’te geçersiz çıkmış numaraya WhatsApp da denenmez', async () => {
    const ilk = await kur();
    await pool.query(
      `INSERT INTO dist.suppressions (tenant_id, channel, to_bidx, reason)
       VALUES ($1,'sms',$2,'invalid_number')`,
      [tenantId, crypto.phoneIndex(ilk.telefon)],
    );
    await worker.processBatch(50, tenantId);
    expect(wa.giden).toHaveLength(0);
    expect((await mesajOku(ilk.mesaj)).error_reason).toBe('invalid_number');
  });

  it('pazarlama mesajlarını durdurdu (131050): izin KAPANMAZ, mesaj başarısız, SMS yedeği gider', async () => {
    const ilk = await kur();
    wa.hata = new WaSendError('wa_blocked', false);
    await worker.processBatch(50, tenantId);
    expect((await mesajOku(ilk.mesaj)).error_reason).toBe('wa_blocked');
    expect(
      (await q(`SELECT wa_ok FROM people.persons WHERE id=$1`, [ilk.kisi])).wa_ok,
    ).toBe(true);
    await worker.processBatch(50, tenantId);
    expect(sms.giden).toHaveLength(1);
  });

  it('şablon reddi önce-WhatsApp kuralında SMS’e düşer, engel yazılmaz', async () => {
    const ilk = await kur();
    wa.hata = new WaSendError('template_rejected', false);
    await worker.processBatch(50, tenantId);
    expect((await mesajOku(ilk.mesaj)).error_reason).toBe('template_rejected');
    expect(
      (
        await q(
          `SELECT count(*)::int AS n FROM dist.suppressions WHERE tenant_id=$1`,
          [tenantId],
        )
      ).n,
    ).toBe(0);
    await worker.processBatch(50, tenantId);
    expect(sms.giden).toHaveLength(1);
  });

  it('geçici WhatsApp hatası ertelenir (kanal değişmez)', async () => {
    const { mesaj } = await kur();
    wa.hata = new WaSendError('temporary', true);
    expect((await worker.processBatch(50, tenantId)).retried).toBe(1);
    expect(await mesajOku(mesaj)).toMatchObject({
      state: 'queued',
      channel: 'whatsapp',
      error_code: 'temporary',
    });
  });
});

describe('kanal sırası (çok kanallı, 27 Kasım)', () => {
  it('SMS → WhatsApp: SMS izni yoksa aynı mesaj WhatsApp’tan gider', async () => {
    const { mesaj } = await kur({ politika: 'sms_whatsapp', smsOk: false });
    expect((await worker.processBatch(50, tenantId)).sent).toBe(1);
    expect(sms.giden).toHaveLength(0);
    expect(wa.giden).toHaveLength(1);
    expect(await mesajOku(mesaj)).toMatchObject({
      channel: 'whatsapp',
      state: 'sent',
    });
  });

  it('SMS → WhatsApp: geçersiz numara WhatsApp’a geçirmez (aynı numara)', async () => {
    sms.hata = new SmsSendError('invalid_number', false);
    const { mesaj, davet } = await kur({ politika: 'sms_whatsapp' });
    expect((await worker.processBatch(50, tenantId)).failed).toBe(1);
    expect((await mesajOku(mesaj)).error_reason).toBe('invalid_number');
    const yedek = await q(
      `SELECT count(*)::int AS n FROM dist.messages WHERE invitation_id=$1 AND retry_of IS NOT NULL`,
      [davet],
    );
    expect(yedek.n).toBe(0);
    expect(wa.giden).toHaveLength(0);
  });

  it('e-postası olmayan kişide sıradaki kanala geçilir', async () => {
    const { mesaj } = await kur({ politika: 'email_sms' });
    expect((await worker.processBatch(50, tenantId)).sent).toBe(1);
    expect(sms.giden).toHaveLength(1);
    expect((await mesajOku(mesaj)).channel).toBe('sms');
  });

  it('hepsine birden: kanal uygun değilse geçiş yok, mesaj başarısız', async () => {
    const { mesaj } = await kur({
      politika: 'sms_whatsapp',
      smsOk: false,
      mod: 'all',
    });
    expect((await worker.processBatch(50, tenantId)).failed).toBe(1);
    expect(wa.giden).toHaveLength(0);
    expect((await mesajOku(mesaj)).error_reason).toBe('no_consent');
  });

  it('hepsine birden: başlarken adresi olan her kanala ayrı mesaj (aynı davet)', async () => {
    const a = await kur({
      politika: 'sms_whatsapp',
      mod: 'all',
      durum: 'scheduled',
      kuyruk: false,
      telefon: '+905550000009',
    });
    await zamanlayici.startDue(new Date(), tenantId);
    const satirlar = await pool.query(
      `SELECT channel::text AS channel, idem_key FROM dist.messages WHERE invitation_id=$1 ORDER BY id`,
      [a.davet],
    );
    expect(satirlar.rows).toEqual([
      { channel: 'sms', idem_key: `invite:${a.davet}:sms` },
      { channel: 'whatsapp', idem_key: `invite:${a.davet}:whatsapp` },
    ]);
  });
});

describe('e-posta kanalı (çok kanallı 3. adım)', () => {
  it.each(['invite', 'reminder'] as const)('şablon yoksa kurumun yerleşik e-postası gider (%s)', async (tur) => {
    const { mesaj, davet } = await kur({ politika: 'email', eposta: 'metin@ornek.com' });
    if (tur === 'reminder') {
      await pool.query("UPDATE dist.messages SET kind='reminder', idem_key=$2 WHERE id=$1", [
        mesaj, `reminder:${davet}`,
      ]);
    }
    await pool.query(
      `INSERT INTO sys.settings (tenant_id, key, value) VALUES ($1,'messages.builtin',$2::jsonb)`,
      [tenantId, JSON.stringify({ email: { [tur]: {
        subject: 'Kurumdan {anket_adi}', body: 'Özel metin {ad}: {link}',
      } } })],
    );
    try {
      await worker.processBatch(50, tenantId);
      expect(posta.giden).toHaveLength(1);
      expect(posta.giden[0]!.subject).toBe('Kurumdan E2E WA Anketi');
      expect(posta.giden[0]!.text).toMatch(/^Özel metin Ayşe: http/);
    } finally {
      await pool.query("DELETE FROM sys.settings WHERE tenant_id=$1 AND key='messages.builtin'", [tenantId]);
    }
  });

  it('davet e-postayla gider: alıcı, konu, kişiye özel bağlantı', async () => {
    const { mesaj } = await kur({
      politika: 'email',
      eposta: 'Ayse.Kaya@Ornek.com',
      telefon: '+905551110001',
    });
    expect((await worker.processBatch(50, tenantId)).sent).toBe(1);
    expect(sms.giden).toHaveLength(0);
    const g = posta.giden[0]!;
    expect(g.to).toBe('Ayse.Kaya@Ornek.com');
    expect(g.subject).toContain('E2E WA Anketi');
    expect(g.text).toMatch(/Merhaba Ayşe,/);
    expect(g.html).toMatch(/href="http/);
    // Abonelikten çık: metinde bağlantı + List-Unsubscribe başlığı (4. adım)
    expect(g.listUnsubscribe).toMatch(/\/abonelik\/\d+\./);
    expect(g.text).toContain(g.listUnsubscribe!);
    expect(await mesajOku(mesaj)).toMatchObject({
      channel: 'email',
      state: 'sent',
    });
  });

  it.each([
    ['AUTH_FAILED', 'smtp_auth_failed'],
    ['CONNECTION_FAILED', 'smtp_connection_failed'],
    ['SEND_FAILED', 'smtp_rejected'],
  ] as const)('son denemede %s hatası kendi koduyla kaydedilir', async (code, reason) => {
    posta.hata = new MailSendError(code);
    const { mesaj } = await kur({
      politika: 'email',
      eposta: 'smtp-test@example.org',
      telefon: '+905551110099',
    });
    await pool.query('UPDATE dist.messages SET attempts=2 WHERE id=$1', [mesaj]);
    await worker.processBatch(50, tenantId);
    expect(await mesajOku(mesaj)).toMatchObject({ channel: 'email', state: 'failed', error_reason: reason });
    expect(sms.giden).toHaveLength(0);
  });

  it('geçersiz adres: engel listesine girer, sıradaki kanal (SMS) denenir', async () => {
    posta.hata = new MailSendError('INVALID_ADDRESS');
    const { mesaj, davet } = await kur({
      politika: 'email_sms',
      eposta: 'yanlis@ornek.com',
      telefon: '+905551110002',
    });
    await worker.processBatch(50, tenantId);
    await worker.processBatch(50, tenantId); // SMS yedeği
    expect((await mesajOku(mesaj)).error_reason).toBe('invalid_email');
    expect(sms.giden).toHaveLength(1);
    const engel = await q(
      `SELECT reason FROM dist.suppressions WHERE tenant_id=$1 AND channel='email' AND to_bidx=$2`,
      [tenantId, crypto.emailIndex('yanlis@ornek.com')],
    );
    expect(engel?.reason).toBe('invalid_email');
    const yedek = await q(
      `SELECT channel::text AS channel FROM dist.messages WHERE invitation_id=$1 AND retry_of=$2`,
      [davet, mesaj],
    );
    expect(yedek?.channel).toBe('sms');
    posta.hata = null;
    const tekrar = await kur({ politika: 'email', eposta: 'yanlis@ornek.com', telefon: '+905551110009' });
    await worker.processBatch(50, tenantId);
    expect((await mesajOku(tekrar.mesaj)).error_reason).toBe('email_suppressed');
    expect(posta.giden).toHaveLength(0);
  });

  it('canlıda SMTP yoksa e-posta atlanır, SMS’ten gider', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    posta.kapali = true;
    postaServisi.unut(tenantId);
    try {
      const { mesaj } = await kur({
        politika: 'email_sms',
        eposta: 'a@ornek.com',
        telefon: '+905551110003',
      });
      await worker.processBatch(50, tenantId);
      expect(posta.giden).toHaveLength(0);
      expect((await mesajOku(mesaj)).channel).toBe('sms');
    } finally {
      vi.unstubAllEnvs();
      postaServisi.unut(tenantId);
    }
  });

  it('e-posta izni kapalıysa SMS’ten gider', async () => {
    const { mesaj } = await kur({
      politika: 'email_sms',
      eposta: 'b@ornek.com',
      epostaOk: false,
      telefon: '+905551110004',
    });
    await worker.processBatch(50, tenantId);
    expect(posta.giden).toHaveLength(0);
    expect((await mesajOku(mesaj)).channel).toBe('sms');
  });
});

describe('kanal şablonları (çok kanallı 5. adım)', () => {
  it('kurumun varsayılan e-posta şablonu kullanılır: konu ve gövde doldurulur, düğme eklenir', async () => {
    await q(
      `INSERT INTO dist.message_templates (tenant_id, channel, kind, name, body, subject, is_default)
       VALUES ($1,'email','invite','E2E posta',$2,'{anket_adi} için görüşünüz',true)`,
      [tenantId, 'Sayın {ad},\n\nLütfen katılın: {link}'],
    );
    try {
      await kur({
        politika: 'email',
        eposta: 'c@ornek.com',
        telefon: '+905551110005',
      });
      await worker.processBatch(50, tenantId);
      const g = posta.giden[0]!;
      expect(g.subject).toBe('E2E WA Anketi için görüşünüz');
      expect(g.text).toMatch(/^Sayın Ayşe,/);
      expect(g.html).toContain('Anketi aç');
    } finally {
      await pool.query(
        `DELETE FROM dist.message_templates WHERE tenant_id=$1 AND channel='email'`,
        [tenantId],
      );
    }
  });

  it('gönderimin seçtiği WhatsApp şablonu (wa_template_id) kullanılır', async () => {
    const id = await sablon({ ad: 'secilen_davet' });
    const { dalga } = await kur();
    await q(`UPDATE dist.waves SET wa_template_id=$2 WHERE id=$1`, [dalga, id]);
    await worker.processBatch(50, tenantId);
    expect(wa.giden[0]!.template.name).toBe('secilen_davet');
  });

  it('seçilen WhatsApp şablonu onaysızsa varsayılana düşülmez, sıradaki kanal', async () => {
    const id = await sablon({ ad: 'onaysiz_davet', onay: 'pending' });
    const { dalga, mesaj } = await kur();
    await q(`UPDATE dist.waves SET wa_template_id=$2 WHERE id=$1`, [dalga, id]);
    await worker.processBatch(50, tenantId);
    expect(wa.giden).toHaveLength(0);
    expect((await mesajOku(mesaj)).channel).toBe('sms');
  });
});

describe('zamanlayıcı kuyruğa ekleme kanalı', () => {
  it('sms kuralı SMS, diğerleri WhatsApp olarak kuyruğa girer', async () => {
    const a = await kur({
      politika: 'sms',
      durum: 'scheduled',
      kuyruk: false,
      telefon: '+905550000001',
    });
    const b = await kur({
      politika: 'whatsapp_sms_fallback',
      durum: 'scheduled',
      kuyruk: false,
      telefon: '+905550000002',
    });
    const c = await kur({
      politika: 'whatsapp',
      durum: 'scheduled',
      kuyruk: false,
      telefon: '+905550000003',
    });
    await zamanlayici.startDue(new Date(), tenantId);
    const kanal = async (davet: string) =>
      (
        await q(`SELECT channel FROM dist.messages WHERE invitation_id=$1`, [
          davet,
        ])
      ).channel;
    expect(await kanal(a.davet)).toBe('sms');
    expect(await kanal(b.davet)).toBe('whatsapp');
    expect(await kanal(c.davet)).toBe('whatsapp');
  });
});
