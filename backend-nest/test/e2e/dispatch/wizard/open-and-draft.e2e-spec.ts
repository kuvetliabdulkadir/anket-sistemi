// Sihirbaz açılış verisi (GET /waves/wizard) ve taslak kaydetme/açma testleri.
// Ortak kurulum: ./ortam.ts
import { describe, expect, it } from 'vitest';
import {
  sunucu,
  yayinli,
  taslakAnket,
  baskasininAnketi,
  oturum,
  giris,
  KISITLI,
  ortamiKur,
} from './ortam.js';

ortamiKur('open-and-draft');

describe('sihirbaz açılışı', () => {
  it('yalnız kendi anketleri; eşik, soru sayısı, telefonun son 4 hanesi', async () => {
    const m = (
      await sunucu.get('/api/waves/wizard').set('Cookie', oturum).expect(200)
    ).body;
    const ids = m.surveys.map((s: { id: string }) => s.id);
    expect(ids).toContain(yayinli);
    expect(ids).toContain(taslakAnket);
    expect(ids).not.toContain(baskasininAnketi);
    expect(
      m.surveys.find((s: { id: string }) => s.id === yayinli),
    ).toMatchObject({
      status: 'scheduled',
      questionCount: 2,
      threshold: 5,
      defaultDays: 10,
    });
    expect(m).toMatchObject({
      canNamed: true,
      myPhoneLast4: '9999',
      features: { smsProvider: true },
    });
    expect(m.templates[0]).toMatchObject({
      kind: 'reminder',
      text: 'Unutmayın {ad}: {link}',
    });
  });
});

describe('taslak', () => {
  it('kaydet (201), güncelle (200), aç; başkası açamaz', async () => {
    const yeni = await sunucu
      .post('/api/waves/drafts')
      .set('Cookie', oturum)
      .send({ state: { surveyId: yayinli, name: 'İlk', step: 1 } })
      .expect(201);
    const id = yeni.body.id;
    await sunucu
      .post('/api/waves/drafts')
      .set('Cookie', oturum)
      .send({ id, state: { surveyId: yayinli, name: 'İkinci', step: 2 } })
      .expect(200);
    const d = (
      await sunucu
        .get(`/api/waves/drafts/${id}`)
        .set('Cookie', oturum)
        .expect(200)
    ).body;
    expect(d).toEqual({
      id,
      state: { surveyId: yayinli, name: 'İkinci', step: 2 },
    });
    const kisitli = await giris(KISITLI);
    await sunucu
      .get(`/api/waves/drafts/${id}`)
      .set('Cookie', kisitli)
      .expect(404);
  });

  it('anketsiz taslak kaydedilmez', async () => {
    const r = await sunucu
      .post('/api/waves/drafts')
      .set('Cookie', oturum)
      .send({ state: { name: 'x' } })
      .expect(422);
    expect(r.body.fields).toEqual({ surveyId: 'required' });
  });
});
