// Gönderimde e-posta ve WhatsApp kanalı, kanal şablonu testleri.
// Ortak kurulum: ./ortam.ts
import { describe, expect, it } from 'vitest';
import {
  sunucu,
  pool,
  tenantId,
  yayinli,
  baskasininAnketi,
  oturum,
  gelecek,
  govde,
  gonder,
  giris,
  GONDEREN,
  KISITLI,
  ortamiKur,
} from './ortam.js';

ortamiKur('channels');

describe('e-posta kanalı ve kanal şablonları', () => {
  const epostaSablonu = async (ad: string, kind = 'invite') =>
    (
      await pool.query(
        `INSERT INTO dist.message_templates (tenant_id, channel, kind, name, body, subject, corporate)
         VALUES ($1,'email',$2,$3,'Merhaba {ad}: {link}','{anket_adi}',true) RETURNING id`,
        [tenantId, kind, ad],
      )
    ).rows[0].id as string;

  it('açılış: e-posta hazır, kanal şablon listeleri döner', async () => {
    const id = await epostaSablonu('E2E E-posta Daveti');
    const m = (
      await sunucu.get('/api/waves/wizard').set('Cookie', oturum).expect(200)
    ).body;
    expect(m.features.email).toBe(true);
    expect(m.emailTemplates).toContainEqual(
      expect.objectContaining({
        id,
        name: 'E2E E-posta Daveti',
        subject: '{anket_adi}',
      }),
    );
    expect(Array.isArray(m.waTemplates)).toBe(true);
    // Şablon yoksa ekranda gösterilecek yerleşik davet metinleri
    expect(m.builtin.sms).toContain('{link}');
    expect(m.builtin.email).toEqual({
      subject: expect.stringContaining('{anket_adi}'),
      body: expect.stringContaining('{link}'),
    });
  });

  it('kanallar verilen sırayla, mod ve e-posta şablonu gönderime yazılır', async () => {
    const sablon = await epostaSablonu('E2E Sıralı Posta');
    const id = (
      await gonder(
        govde({
          channels: ['email', 'sms'],
          sendMode: 'all',
          emailTemplateId: sablon,
          endAt: gelecek(9),
        }),
      ).expect(201)
    ).body.id;
    const { rows } = await pool.query(
      `SELECT channel_order, send_mode, email_template_id::text AS e, wa_template_id FROM dist.waves WHERE id=$1`,
      [id],
    );
    expect(rows[0]).toEqual({
      channel_order: ['email', 'sms'],
      send_mode: 'all',
      e: sablon,
      wa_template_id: null,
    });
  });

  it('başka kanalın ya da hatırlatma türündeki şablon seçilemez (422)', async () => {
    const hatirlatma = await epostaSablonu('E2E Posta Hatırlatma', 'reminder');
    const r = await gonder(
      govde({ channels: ['email', 'sms'], emailTemplateId: hatirlatma }),
    ).expect(422);
    expect(r.body.fields).toEqual({ emailTemplateId: 'template' });
  });

  it('channel.email izni olmayan e-posta kanalını seçemez (403)', async () => {
    const kisitli = await giris(KISITLI);
    await gonder(
      govde({ surveyId: baskasininAnketi, channels: ['email'] }),
      kisitli,
    ).expect(403);
  });

  it('kendine test e-postası: gönderilir, test kaydı e-posta kanalıyla tutulur', async () => {
    await sunucu
      .post('/api/waves/test-email')
      .set('Cookie', oturum)
      .send({ surveyId: yayinli })
      .expect(204);
    const { rows } = await pool.query(
      `SELECT channel::text AS channel, state::text AS state FROM dist.messages
        WHERE kind='test' AND user_id=(SELECT id FROM iam.users WHERE lower(email)=lower($1))
        ORDER BY id DESC LIMIT 1`,
      [GONDEREN],
    );
    expect(rows[0]).toEqual({ channel: 'email', state: 'sent' });
  });
});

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
