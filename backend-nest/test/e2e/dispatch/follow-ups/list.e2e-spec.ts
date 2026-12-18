// Müşteri takip listesi uçtan uca testleri.
// Akış gerçek doldurmadan geçer: otomatik gönderim (kural takibi açık) → anket sonunda
// "İletişime geçelim mi?" → yalnız Evet diyen takip listesine düşer.
// Kurulum: isimli anket (NPS + uzun metin), takip açık kural (npsMax 6). Üç müşteri:
//   Ayşe: NPS 3 + Evet → düşük puanlı satır;  Bora: NPS 9 + Evet → satır;  Cem: NPS 2 + Hayır → satır YOK.
// TAKIPCI: automation.manage + customer.followup (2FA kurulu), kuralın sahibi. YONETICI: yalnız automation.manage.
import { describe, expect, it } from 'vitest';
import {
  YONETICI,
  doldur,
  giris,
  kayitlar,
  kuralId,
  oturum,
  ortamiKur,
  pool,
  sunucu,
} from './ortam.js';

ortamiKur('list');

describe('müşteri takip listesi', () => {
  it('otomatik gönderimde anket izin sorusuyla açılır; yalnız Evet diyen listeye düşer', async () => {
    const anket = await doldur('Ayşe', {
      nps: 3,
      yorum: 'Teslimat çok gecikti',
      __consent: 'yes',
    });
    expect(anket.contactConsent).toBe(true);
    await doldur('Bora', { nps: 9, __consent: 'yes' });
    await doldur('Cem', { nps: 2, yorum: 'Kötü', __consent: 'no' });

    const satirlar = (
      await pool.query(
        `SELECT f.low, p.first_name AS ad FROM dist.follow_ups f
           JOIN resp.responses r ON r.id = f.response_id JOIN people.persons p ON p.id = r.person_id
          WHERE f.rule_id = $1 ORDER BY p.first_name`,
        [kuralId],
      )
    ).rows;
    expect(satirlar).toEqual([
      { low: true, ad: 'Ayşe' },
      { low: false, ad: 'Bora' },
    ]);
  });

  it('liste: müşteri, maskeli telefon, bayi, işlem günü, puan, yorum; Hayır diyen yok; açılış kaydı', async () => {
    const r = await sunucu
      .get(`/api/automations/${kuralId}/follow-ups`)
      .set('Cookie', oturum)
      .expect(200);
    expect(r.body.map((x: { customer: string }) => x.customer).sort()).toEqual([
      'Ayşe Müşteri',
      'Bora Müşteri',
    ]);
    const ayse = r.body.find(
      (x: { customer: string }) => x.customer === 'Ayşe Müşteri',
    );
    expect(ayse).toEqual({
      id: expect.stringMatching(/^\d+$/),
      customer: 'Ayşe Müşteri',
      phoneMasked: '•• 1111',
      dealer: 'Bayi Merkez',
      txDate: '2026-11-15',
      scores: [{ label: 'Bizi tavsiye eder misiniz?', value: 3, max: 10 }],
      comment: 'Teslimat çok gecikti',
      low: true,
      status: 'new',
      note: '',
    });
    const [son] = (await kayitlar()).slice(-1);
    expect(son).toEqual({ action: 'followUp.opened', meta: { count: 2 } });
  });

  it('durum ve not güncellenir; kayıtta not metni yok; başka kuralın satırı 404', async () => {
    const liste = (
      await sunucu
        .get(`/api/automations/${kuralId}/follow-ups`)
        .set('Cookie', oturum)
    ).body;
    const ayse = liste.find(
      (x: { customer: string }) => x.customer === 'Ayşe Müşteri',
    );
    await sunucu
      .put(`/api/automations/${kuralId}/follow-ups/${ayse.id}`)
      .set('Cookie', oturum)
      .send({ status: 'called', note: 'Gizli not: yarın tekrar ara' })
      .expect(204);
    const [son] = (await kayitlar()).slice(-1);
    expect(son).toEqual({
      action: 'followUp.updated',
      meta: { followUp: ayse.id, status: 'called', noteChanged: true },
    });
    expect(JSON.stringify(await kayitlar())).not.toContain('Gizli not');
    const yeni = (
      await sunucu
        .get(`/api/automations/${kuralId}/follow-ups`)
        .set('Cookie', oturum)
    ).body.find((x: { id: string }) => x.id === ayse.id);
    expect(yeni).toMatchObject({
      status: 'called',
      note: 'Gizli not: yarın tekrar ara',
    });

    await sunucu
      .put(`/api/automations/${kuralId}/follow-ups/999999999`)
      .set('Cookie', oturum)
      .send({ status: 'resolved' })
      .expect(404);
    await sunucu
      .put(`/api/automations/${kuralId}/follow-ups/${ayse.id}`)
      .set('Cookie', oturum)
      .send({ status: 'arandi' })
      .expect(400);
  });

  it('olay kaydında takip bayrağı; panoda takip bekleyen sayısı', async () => {
    const olaylar = (
      await sunucu
        .get(`/api/automations/${kuralId}/events`)
        .set('Cookie', oturum)
        .expect(200)
    ).body as { customer: string; followUp: boolean }[];
    expect(
      Object.fromEntries(olaylar.map((o) => [o.customer, o.followUp])),
    ).toEqual({
      'Ayşe Müşteri': true,
      'Bora Müşteri': true,
      'Cem Müşteri': false,
    });
    // Ayşe "arandı" → yalnız Bora yeni
    const pano = await sunucu
      .get('/api/dashboard/automations')
      .set('Cookie', oturum)
      .expect(200);
    expect(pano.body.followUps).toBe(1);
  });

  it('müşteri takibi izni yoksa 403', async () => {
    const c = await giris(YONETICI);
    await sunucu
      .get(`/api/automations/${kuralId}/follow-ups`)
      .set('Cookie', c)
      .expect(403);
  });
});
