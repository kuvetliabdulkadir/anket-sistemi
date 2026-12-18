// Zamanlayıcının kuyruğa eklediği mesajın kanalı.
// Gerçek veritabanı; SMS, WhatsApp ve e-posta sürücüleri yerine gelenleri kaydeden test sürücüleri.
import { describe, expect, it } from 'vitest';
import { ortamiKur, zamanlayici, tenantId, q, kur } from './ortam.js';
ortamiKur('zamanlayici');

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
