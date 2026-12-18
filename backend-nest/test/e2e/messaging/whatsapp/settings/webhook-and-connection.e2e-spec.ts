// Ayarlar → WhatsApp uçları: webhook anahtarı, kuyruğun hesabı kullanması, bağlantı denemesi ve şablon onayı.
// Sözleşme: frontend/packages/api/src/settings.ts
import type { WaGonderim } from '../../../../../src/modules/messaging/messaging.types.js';
import { describe, expect, it } from 'vitest';
import {
  ADMIN,
  YONETICI,
  META_ANAHTAR,
  kurucu,
  pool,
  sunucu,
  tenantId,
  ilkKayit,
  router,
  giris,
  ortamiKur,
} from './ortam.js';
ortamiKur('baglanti');

describe('Ayarlar → WhatsApp — webhook, bağlantı ve şablon onayı', () => {
  it('webhook: doğrulama kodu bir kez üretilir; uygulama anahtarı şifreli, geri okunmaz, hesapsız yazılamaz', async () => {
    const o = await giris(ADMIN);
    const put = (b: Record<string, unknown>) =>
      sunucu
        .put('/api/settings/whatsapp')
        .set('Cookie', o)
        .send({ enabled: true, ...b });
    const ANAHTAR = 'abcdef0123456789abcdef0123456789';

    // Meta hesabı yokken: webhook bilgisi yok, anahtar yazılamaz
    expect(
      (await sunucu.get('/api/settings/whatsapp').set('Cookie', o)).body
        .webhook,
    ).toBeNull();
    expect((await put({ appSecret: ANAHTAR }).expect(422)).body.fields).toEqual(
      { appSecret: 'noAccount' },
    );

    const ilk = (
      await put({ phoneNumberId: '1234567890', token: META_ANAHTAR }).expect(
        200,
      )
    ).body.webhook;
    expect(
      (
        await put({ phoneNumberId: '1234567890', appSecret: 'kısa' }).expect(
          422,
        )
      ).body.fields,
    ).toEqual({ appSecret: 'format' });
    const v = (
      await put({ phoneNumberId: '1234567890', appSecret: ANAHTAR }).expect(200)
    ).body;
    expect(v.webhook).toMatchObject({
      verifyToken: ilk.verifyToken,
      appSecretSet: true,
      appSecretLast4: '6789',
    });
    expect(JSON.stringify(v)).not.toContain(ANAHTAR);

    // Kod değişmez; anahtarsız kayıt eskisini korur
    await put({ phoneNumberId: '1234567890', apiVersion: 'v22.0' }).expect(200);
    const son = (await sunucu.get('/api/settings/whatsapp').set('Cookie', o))
      .body.webhook;
    expect(son).toMatchObject({
      verifyToken: ilk.verifyToken,
      appSecretSet: true,
    });

    const { rows } = await pool.query(
      `SELECT meta FROM audit.log WHERE tenant_id=$1 AND id > $2::bigint AND action='setting.whatsapp' ORDER BY id`,
      [tenantId, ilkKayit],
    );
    expect(JSON.stringify(rows)).not.toContain(ANAHTAR);
    expect(
      rows.some((r) =>
        r.meta.diff.some((d: { field: string }) => d.field === 'appSecret'),
      ),
    ).toBe(true);
  });

  it('kuyruk kurumun Meta hesabıyla gönderir; kaydedince yeni hesap hemen devreye girer', async () => {
    const o = await giris(ADMIN);
    const mesaj: WaGonderim = {
      to: '+905551112233',
      template: { name: 'anket_davet', lang: 'tr' },
      params: [],
      ref: 'r',
      tenantId,
    };
    expect((await router.send(mesaj)).accountId).toBeNull();
    expect(kurucu.giden.at(-1)!.hesap).toBe('sahte');

    await sunucu
      .put('/api/settings/whatsapp')
      .set('Cookie', o)
      .send({ enabled: true, phoneNumberId: '1234567890', token: META_ANAHTAR })
      .expect(200);
    const s = await router.send(mesaj);
    expect(s.accountId).toMatch(/^\d+$/);
    expect(kurucu.giden.at(-1)!.hesap).toBe(`meta:1234567890:${META_ANAHTAR}`);
  });

  it('bağlantı denemesi: hesap yoksa NOT_CONFIGURED; varsa numara bilgisi; hata kodu hesaba yazılır', async () => {
    const o = await giris(ADMIN);
    const dene = () =>
      sunucu.post('/api/settings/whatsapp/test').set('Cookie', o).expect(200);
    expect((await dene()).body).toEqual({
      ok: false,
      errorCode: 'NOT_CONFIGURED',
    });

    await sunucu
      .put('/api/settings/whatsapp')
      .set('Cookie', o)
      .send({
        enabled: false,
        phoneNumberId: '1234567890',
        token: META_ANAHTAR,
      })
      .expect(200);
    expect((await dene()).body).toEqual({
      ok: true,
      phone: '+1 555 0100',
      name: 'Özbağ',
      quality: 'GREEN',
      errorCode: null,
    });
    kurucu.bilgi = { ok: false, code: 'AUTH_FAILED' };
    expect((await dene()).body).toEqual({
      ok: false,
      errorCode: 'AUTH_FAILED',
    });
    expect(
      (await sunucu.get('/api/settings/whatsapp').set('Cookie', o)).body
        .lastErrorCode,
    ).toBe('AUTH_FAILED');
    const yon = await giris(YONETICI);
    await sunucu
      .post('/api/settings/whatsapp/test')
      .set('Cookie', yon)
      .expect(403);
  });

  it('şablon onayı Meta’dan okunur: WABA kimliği yoksa bekliyor; kaydederken ve Yenile’de sorulur', async () => {
    const o = await giris(ADMIN);
    const sablon = () =>
      sunucu
        .post('/api/message-templates')
        .set('Cookie', o)
        .send({
          name: 'WA davet',
          kind: 'invite',
          channel: 'whatsapp',
          text: 'Merhaba {ad}: {link}',
          corporate: true,
          waTemplateName: 'anket_davet',
          waLang: 'tr',
        })
        .expect(201);
    kurucu.sablonlar = { 'anket_davet:tr': 'approved' };

    // Hesap var ama WABA kimliği yok: sorulamaz
    await sunucu
      .put('/api/settings/whatsapp')
      .set('Cookie', o)
      .send({ enabled: true, phoneNumberId: '1234567890', token: META_ANAHTAR })
      .expect(200);
    expect((await sablon()).body.waApproval).toBe('pending');
    expect(kurucu.sorulan).toHaveLength(0);

    await sunucu
      .put('/api/settings/whatsapp')
      .set('Cookie', o)
      .send({ enabled: true, phoneNumberId: '1234567890', wabaId: '55555' })
      .expect(200);
    const t = (await sablon()).body;
    expect(t.waApproval).toBe('approved');
    expect(kurucu.sorulan).toEqual(['55555/anket_davet/tr']);

    // Meta'da duraklatıldı → Yenile → reddedildi; kuyruk artık bu şablonla WhatsApp göndermez
    kurucu.sablonlar = { 'anket_davet:tr': 'rejected' };
    expect(
      (
        await sunucu
          .post(`/api/message-templates/${t.id}/wa-status`)
          .set('Cookie', o)
          .expect(200)
      ).body.waApproval,
    ).toBe('rejected');
    const { rows } = await pool.query(
      `SELECT wa_approval FROM dist.message_templates WHERE id = $1`,
      [t.id],
    );
    expect(rows[0].wa_approval).toBe('rejected');
  });
});
