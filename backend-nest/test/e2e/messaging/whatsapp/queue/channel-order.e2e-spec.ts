// Kanal sırası ve zamanlayıcının kuyruğa eklediği mesajın kanalı.
// Gerçek veritabanı; SMS, WhatsApp ve e-posta sürücüleri yerine gelenleri kaydeden test sürücüleri.
import { describe, expect, it } from 'vitest';
import { SmsSendError } from '../../../../../src/modules/messaging/messaging.types.js';
import {
  ortamiKur,
  sms,
  wa,
  pool,
  worker,
  zamanlayici,
  tenantId,
  q,
  kur,
  mesajOku,
} from './ortam.js';
ortamiKur('kanal_sirasi');

describe('kanal sırası', () => {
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
