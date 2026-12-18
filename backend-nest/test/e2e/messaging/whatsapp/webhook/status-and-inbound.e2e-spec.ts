// WhatsApp webhook: Meta doğrulaması, imza, durumların yalnız ileri gitmesi, yok sayılan bildirimler
// ve gelen "DUR" mesajıyla WhatsApp izninin kapanması.
import { describe, expect, it } from 'vitest';
import {
  sunucu,
  pool,
  hesaplar,
  dalgalar,
  kanalHesaplari,
  tenantId,
  kullaniciId,
  dogrulamaKodu,
  q,
  govde,
  gelenGovde,
  imzala,
  gonder,
  kur,
  mesajOku,
  davetDurumu,
  olaylar,
  yedekler,
  ortamiKur,
} from './ortam.js';
ortamiKur('durum', '7770001112');

describe('WhatsApp webhook — doğrulama, durum ve gelen mesaj', () => {
  it('doğrulama: kod doğruysa challenge döner; yanlış kod / mod 403', async () => {
    const r = await sunucu
      .get('/api/webhook/whatsapp')
      .query({
        'hub.mode': 'subscribe',
        'hub.verify_token': dogrulamaKodu,
        'hub.challenge': '12345',
      })
      .expect(200);
    expect(r.text).toBe('12345');
    await sunucu
      .get('/api/webhook/whatsapp')
      .query({
        'hub.mode': 'subscribe',
        'hub.verify_token': 'yanlis',
        'hub.challenge': '1',
      })
      .expect(403);
    await sunucu
      .get('/api/webhook/whatsapp')
      .query({
        'hub.mode': 'unsubscribe',
        'hub.verify_token': dogrulamaKodu,
        'hub.challenge': '1',
      })
      .expect(403);
  });

  it('imza: yoksa / yanlış anahtarla / gövde değiştirilmişse 403, hiçbir şey yazılmaz; bozuk gövde 400', async () => {
    const { mesaj, wamid } = await kur();
    const g = govde([{ id: wamid, status: 'delivered' }]);
    await gonder(g, 'yok').expect(403);
    await gonder(g, imzala(JSON.stringify(g), 'baskaAnahtar0123456789')).expect(
      403,
    );
    // İmza başka gövdenin
    await gonder(
      g,
      imzala(JSON.stringify(govde([{ id: wamid, status: 'read' }]))),
    ).expect(403);
    expect((await mesajOku(mesaj)).state).toBe('sent');
    await sunucu
      .post('/api/webhook/whatsapp')
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', imzala('{bozuk'))
      .send('{bozuk')
      .expect(400);
  });

  it('iletildi → okundu ileri gider; geç gelen "gönderildi"/"iletildi" ve tekrar geri almaz; son bildirim yazılır', async () => {
    const { mesaj, davet, wamid } = await kur();
    await gonder(govde([{ id: wamid, status: 'delivered' }])).expect(200);
    expect((await mesajOku(mesaj)).state).toBe('delivered');
    expect(await davetDurumu(davet)).toBe('delivered');
    await gonder(govde([{ id: wamid, status: 'read' }])).expect(200);
    // Sıra dışı ve tekrar
    await gonder(
      govde([
        { id: wamid, status: 'sent' },
        { id: wamid, status: 'delivered' },
        { id: wamid, status: 'read' },
      ]),
    ).expect(200);
    // okunduktan sonra gelen "gitmedi" de geri almaz
    await gonder(govde([{ id: wamid, status: 'failed', code: 131026 }])).expect(
      200,
    );
    expect((await mesajOku(mesaj)).state).toBe('read');
    expect(await davetDurumu(davet)).toBe('read');
    expect(await olaylar(mesaj)).toEqual(['delivered', 'read']);
    expect(await yedekler(mesaj)).toEqual([]);
    expect((await hesaplar.gorunumu(tenantId))!.lastWebhookAt).not.toBeNull();
  });

  it('panel: gönderim raporunda okundu sayılır (iletildi içinde), Sistem kartına son bildirim gider', async () => {
    const { dalga, wamid } = await kur();
    await gonder(govde([{ id: wamid, status: 'read' }])).expect(200);
    const d = (await dalgalar.one(tenantId, kullaniciId, dalga))!;
    expect([d.delivered, d.read]).toEqual([1, 1]);
    const wa = (await dalgalar.byChannel(dalga)).find(
      (k) => k.channel === 'whatsapp',
    )!;
    expect([wa.sent, wa.delivered, wa.read]).toEqual([1, 1, 1]);
    const h = (await kanalHesaplari.gorunumu(tenantId, 'whatsapp'))!;
    expect(h.webhookSet).toBe(true);
    expect(h.lastWebhookAt).not.toBeNull();
  });

  it('başka numaranın bildirimi ve tanınmayan mesaj kimliği yok sayılır (200)', async () => {
    const { mesaj, wamid } = await kur();
    await gonder(govde([{ id: wamid, status: 'read' }], '1231231234')).expect(
      200,
    );
    await gonder(govde([{ id: 'wamid.bilinmeyen', status: 'read' }])).expect(
      200,
    );
    expect((await mesajOku(mesaj)).state).toBe('sent');
  });

  it('gelen "DUR": izin kapanır + denetim kaydı (bir kez); başka metin, başka kurumun numarası yok sayılır', async () => {
    const { kisi } = await kur();
    const waOk = async () =>
      (await q(`SELECT wa_ok FROM people.persons WHERE id=$1`, [kisi])).wa_ok;
    const kayitlar = async () =>
      (
        await pool.query(
          `SELECT actor_id, meta FROM audit.log WHERE tenant_id=$1 AND action='person.waOptout' AND subject_id=$2`,
          [tenantId, String(kisi)],
        )
      ).rows;

    await gonder(
      gelenGovde([{ from: '905559998877', metin: 'merhaba' }]),
    ).expect(200);
    await gonder(
      gelenGovde([{ from: '905559998877', metin: 'DUR' }], '1231231234'),
    ).expect(200);
    expect(await waOk()).toBe(true);

    await gonder(
      gelenGovde([{ from: '905559998877', metin: ' iptal. ' }]),
    ).expect(200);
    await gonder(gelenGovde([{ from: '905559998877', metin: 'STOP' }])).expect(
      200,
    );
    expect(await waOk()).toBe(false);
    expect(await kayitlar()).toEqual([
      { actor_id: null, meta: { channel: 'whatsapp' } },
    ]);
    // SMS izni değişmez
    expect(
      (await q(`SELECT sms_ok FROM people.persons WHERE id=$1`, [kisi])).sms_ok,
    ).toBe(true);
  });
});
