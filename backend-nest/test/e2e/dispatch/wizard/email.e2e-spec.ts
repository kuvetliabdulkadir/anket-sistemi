// Gönderimde e-posta kanalı ve kanal şablonu testleri.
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

ortamiKur('email');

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
