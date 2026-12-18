// WhatsApp webhook: sonradan "gitmedi" bildirimi, SMS yedeği ve hepsine birden gönderimde en iyi kanal sonucu.
import { describe, expect, it, vi } from 'vitest';
import {
  TELEFON,
  isci,
  smsRaporu,
  crypto,
  tenantId,
  hesapId,
  q,
  govde,
  gonder,
  kur,
  mesajOku,
  davetDurumu,
  olaylar,
  yedekler,
  ortamiKur,
} from './ortam.js';
ortamiKur('yedek', '7770001113');

describe('WhatsApp webhook — gitmedi bildirimi ve SMS yedeği', () => {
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
});
