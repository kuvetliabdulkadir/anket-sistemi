// Sihirbaz taslağı kaydetme ve açma testleri.
// Ortak kurulum: ./ortam.ts
import { describe, expect, it } from 'vitest';
import { sunucu, yayinli, oturum, giris, KISITLI, ortamiKur } from './ortam.js';

ortamiKur('draft');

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
