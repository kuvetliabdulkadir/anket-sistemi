// Gönderimde WhatsApp kanalı testleri.
// Ortak kurulum: ./ortam.ts
import { describe, expect, it } from 'vitest';
import {
  sunucu,
  pool,
  tenantId,
  baskasininAnketi,
  oturum,
  gelecek,
  govde,
  gonder,
  giris,
  KISITLI,
  ortamiKur,
} from './ortam.js';

ortamiKur('whatsapp');

describe('WhatsApp kanalı', () => {
  const waAyari = (acik: boolean) =>
    pool.query(
      `INSERT INTO sys.settings (tenant_id, key, value) VALUES ($1,'whatsapp.enabled',$2::jsonb)
       ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value`,
      [tenantId, JSON.stringify(acik)],
    );

  it('ayar kapalıyken seçilemez; açıkken channel.whatsapp izni gerekir; kanallar gönderim kuralına yazılır', async () => {
    await waAyari(false);
    try {
      expect(
        (await gonder(govde({ channels: ['whatsapp'] })).expect(422)).body
          .fields,
      ).toEqual({ channels: 'whatsapp_disabled' });

      await waAyari(true);
      const kisitli = await giris(KISITLI);
      await gonder(
        govde({ surveyId: baskasininAnketi, channels: ['whatsapp', 'sms'] }),
        kisitli,
      ).expect(403);

      const ikisi = (
        await gonder(govde({ channels: ['whatsapp', 'sms'] })).expect(201)
      ).body.id;
      // Yalnız WhatsApp: kişinin WhatsApp izni (wa_ok) gerekir; SMS izni yetmez.
      // Yeni kişide izin varsayılan açık (056), burada kapatılır.
      await pool.query(
        `UPDATE people.persons SET wa_ok = false WHERE tenant_id = $1`,
        [tenantId],
      );
      expect(
        (
          await gonder(
            govde({ channels: ['whatsapp'], smsText: null, endAt: gelecek(8) }),
          ).expect(422)
        ).body.code,
      ).toBe('AUDIENCE_EMPTY');
      await pool.query(
        `UPDATE people.persons SET wa_ok = true WHERE tenant_id = $1`,
        [tenantId],
      );
      // Yalnız WhatsApp: SMS metni gerekmez, saklanmaz
      const yalniz = (
        await gonder(
          govde({ channels: ['whatsapp'], smsText: null, endAt: gelecek(8) }),
        ).expect(201)
      ).body.id;
      const satir = async (id: string) =>
        (
          await pool.query(
            `SELECT channel_order, send_mode, sms_text FROM dist.waves WHERE id=$1`,
            [id],
          )
        ).rows[0];
      // Kanallar verilen sırayla denenir (053); mod verilmezse sırayla
      expect(await satir(ikisi)).toMatchObject({
        channel_order: ['whatsapp', 'sms'],
        send_mode: 'sequential',
      });
      expect(await satir(yalniz)).toEqual({
        channel_order: ['whatsapp'],
        send_mode: 'sequential',
        sms_text: null,
      });
      // Gönderim görünümü kanalları kuraldan okur; kuyruğa WhatsApp olarak girer
      expect(
        (
          await sunucu
            .get(`/api/waves/${ikisi}`)
            .set('Cookie', oturum)
            .expect(200)
        ).body.channels,
      ).toEqual(['whatsapp', 'sms']);
      const { rows } = await pool.query(
        `SELECT DISTINCT m.channel::text AS channel FROM dist.messages m
           JOIN dist.invitations i ON i.id = m.invitation_id WHERE i.wave_id = $1 AND m.retry_of IS NULL`,
        [yalniz],
      );
      expect(rows.map((r) => r.channel)).toEqual(['whatsapp']);
    } finally {
      await waAyari(false);
      await pool.query(
        `UPDATE people.persons SET wa_ok = false WHERE tenant_id = $1`,
        [tenantId],
      );
    }
  });
});
