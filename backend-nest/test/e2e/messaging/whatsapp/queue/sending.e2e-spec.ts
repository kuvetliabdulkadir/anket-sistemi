// WhatsApp kuyruğu — kanal seçimi, SMS'e düşme ve 90 günlük engel.
// Gerçek veritabanı; SMS, WhatsApp ve e-posta sürücüleri yerine gelenleri kaydeden test sürücüleri.
import { describe, expect, it, vi } from 'vitest';
import {
  SmsSendError,
  WaSendError,
} from '../../../../../src/modules/messaging/messaging.types.js';
import { MailSendError } from '../../../../../src/modules/mail/mail.types.js';
import {
  ortamiKur,
  sms,
  posta,
  wa,
  pool,
  worker,
  crypto,
  tenantId,
  q,
  waAyari,
  sablon,
  kur,
  mesajOku,
} from './ortam.js';
ortamiKur('kuyruk');

describe('WhatsApp kuyruğu', () => {
  it.each(['sms', 'email'])(
    'yalnız %s seçildiyse hata diğer kanalı açmaz',
    async (politika) => {
      const { davet } = await kur({ politika, eposta: 'uygun@ornek.com' });
      if (politika === 'sms')
        sms.hata = new SmsSendError('operator_rejected', false);
      else posta.hata = new MailSendError('SEND_FAILED');
      await worker.processBatch(50, tenantId);
      await worker.processBatch(50, tenantId);
      const { rows } = await pool.query(
        'SELECT channel, state FROM dist.messages WHERE invitation_id=$1',
        [davet],
      );
      expect(rows).toEqual([{ channel: politika, state: 'failed' }]);
      expect(posta.giden).toHaveLength(0);
      expect(sms.giden).toHaveLength(0);
    },
  );

  it.each([
    [undefined, 'temporary'],
    ['AUTH_FAILED', 'sms_auth_failed'],
    ['NO_BALANCE', 'sms_no_balance'],
  ] as const)(
    'SMS hatasında (%s) ilk denemeden sonra tek e-posta gönderilir',
    async (kod, sebep) => {
      const { mesaj, davet } = await kur({
        politika: 'sms_email',
        eposta: 'yedek@ornek.com',
      });
      sms.hata = new SmsSendError('temporary', true, kod);
      await worker.processBatch(50, tenantId);
      expect(await mesajOku(mesaj)).toMatchObject({
        state: 'failed',
        attempts: 1,
        error_reason: sebep,
      });
      expect(
        await q('SELECT delivery_state FROM dist.invitations WHERE id=$1', [
          davet,
        ]),
      ).toMatchObject({ delivery_state: 'queued' });
      await worker.processBatch(50, tenantId);
      await worker.processBatch(50, tenantId);
      expect(posta.giden.map((x) => x.to)).toEqual(['yedek@ornek.com']);
      expect(
        await q('SELECT channel, state FROM dist.messages WHERE retry_of=$1', [
          mesaj,
        ]),
      ).toMatchObject({ channel: 'email', state: 'sent' });
      expect(
        await q('SELECT delivery_state FROM dist.invitations WHERE id=$1', [
          davet,
        ]),
      ).toMatchObject({ delivery_state: 'sent' });
    },
  );

  it('SMS hesap hatası ve atlanan e-postanın nedeni birlikte saklanır', async () => {
    const { mesaj } = await kur({
      politika: 'sms_email',
      eposta: 'yedek@ornek.com',
      epostaOk: false,
    });
    sms.hata = new SmsSendError('temporary', true, 'AUTH_FAILED');
    await worker.processBatch(50, tenantId);
    expect(await mesajOku(mesaj)).toMatchObject({
      state: 'failed',
      attempts: 1,
      error_reason: 'sms_auth_failed',
      error_code: 'email_skipped:no_consent',
    });
    expect(posta.giden).toHaveLength(0);
  });

  it.each(['izinsiz', 'engelli', 'hepsi'])(
    'SMS hatası fazladan e-posta oluşturmaz (%s)',
    async (mod) => {
      const eposta = 'yedek@ornek.com';
      const { mesaj, dalga } = await kur({
        politika: 'sms_email',
        eposta,
        epostaOk: mod !== 'izinsiz',
      });
      if (mod === 'hepsi')
        await pool.query("UPDATE dist.waves SET send_mode='all' WHERE id=$1", [
          dalga,
        ]);
      if (mod === 'engelli')
        await pool.query(
          "INSERT INTO dist.suppressions (tenant_id,channel,to_bidx,reason) VALUES ($1,'email',$2,'invalid_email')",
          [tenantId, crypto.emailIndex(eposta)],
        );
      sms.hata = new SmsSendError('temporary', true);
      expect((await worker.processBatch(50, tenantId)).retried).toBe(1);
      expect(await mesajOku(mesaj)).toMatchObject({
        state: 'queued',
        attempts: 1,
      });
      expect(
        (
          await pool.query('SELECT id FROM dist.messages WHERE retry_of=$1', [
            mesaj,
          ])
        ).rows,
      ).toHaveLength(0);
    },
  );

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
    const depo = (
      worker as unknown as {
        repo: { claim: (...a: unknown[]) => Promise<unknown> };
      }
    ).repo;
    const asil = depo.claim.bind(depo);
    const casus = vi
      .spyOn(depo, 'claim')
      .mockImplementationOnce(async (...a: unknown[]) => {
        const alinan = await asil(...a);
        await q(`UPDATE people.persons SET wa_ok=false WHERE id=$1`, [kisi]);
        return alinan;
      });
    await worker.processBatch(50, tenantId);
    casus.mockRestore();
    expect(wa.giden).toHaveLength(0);
    expect(sms.giden).toHaveLength(1);
    expect(await mesajOku(mesaj)).toMatchObject({
      channel: 'sms',
      state: 'sent',
    });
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
      (await q(`SELECT wa_ok FROM people.persons WHERE id=$1`, [ilk.kisi]))
        .wa_ok,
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
