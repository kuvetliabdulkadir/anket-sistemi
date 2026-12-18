// Kuyrukta e-posta kanalı ve kanala göre mesaj şablonları.
// Gerçek veritabanı; SMS, WhatsApp ve e-posta sürücüleri yerine gelenleri kaydeden test sürücüleri.
import { describe, expect, it, vi } from 'vitest';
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
  postaServisi,
  q,
  sablon,
  kur,
  mesajOku,
} from './ortam.js';
ortamiKur('eposta');

describe('e-posta kanalı', () => {
  it.each(['invite', 'reminder'] as const)(
    'şablon yoksa kurumun yerleşik e-postası gider (%s)',
    async (tur) => {
      const { mesaj, davet } = await kur({
        politika: 'email',
        eposta: 'metin@ornek.com',
      });
      if (tur === 'reminder') {
        await pool.query(
          "UPDATE dist.messages SET kind='reminder', idem_key=$2 WHERE id=$1",
          [mesaj, `reminder:${davet}`],
        );
      }
      await pool.query(
        `INSERT INTO sys.settings (tenant_id, key, value) VALUES ($1,'messages.builtin',$2::jsonb)`,
        [
          tenantId,
          JSON.stringify({
            email: {
              [tur]: {
                subject: 'Kurumdan {anket_adi}',
                body: 'Özel metin {ad}: {link}',
              },
            },
          }),
        ],
      );
      try {
        await worker.processBatch(50, tenantId);
        expect(posta.giden).toHaveLength(1);
        expect(posta.giden[0]!.subject).toBe('Kurumdan E2E WA Anketi');
        expect(posta.giden[0]!.text).toMatch(/^Özel metin Ayşe: http/);
      } finally {
        await pool.query(
          "DELETE FROM sys.settings WHERE tenant_id=$1 AND key='messages.builtin'",
          [tenantId],
        );
      }
    },
  );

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
    // Abonelikten çık: metinde bağlantı + List-Unsubscribe başlığı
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
  ] as const)(
    'son denemede %s hatası kendi koduyla kaydedilir',
    async (code, reason) => {
      posta.hata = new MailSendError(code);
      const { mesaj } = await kur({
        politika: 'email',
        eposta: 'smtp-test@example.org',
        telefon: '+905551110099',
      });
      await pool.query('UPDATE dist.messages SET attempts=2 WHERE id=$1', [
        mesaj,
      ]);
      await worker.processBatch(50, tenantId);
      expect(await mesajOku(mesaj)).toMatchObject({
        channel: 'email',
        state: 'failed',
        error_reason: reason,
      });
      expect(sms.giden).toHaveLength(0);
    },
  );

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
    const tekrar = await kur({
      politika: 'email',
      eposta: 'yanlis@ornek.com',
      telefon: '+905551110009',
    });
    await worker.processBatch(50, tenantId);
    expect((await mesajOku(tekrar.mesaj)).error_reason).toBe(
      'email_suppressed',
    );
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

describe('kanal şablonları', () => {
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
