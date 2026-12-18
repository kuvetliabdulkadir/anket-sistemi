// Otomatik gönderim kurallarında kurum izolasyonu: oluşturma ve güncellemede yabancı anket/birim reddedilir.
import { describe, expect, it } from 'vitest';
import {
  ortamiKur,
  bAnket,
  aBirim1,
  aBirim2,
  bBirim,
  sunucu,
  oturum,
  kurallar,
  olustur,
  hata,
  kural,
} from './ortam.js';

ortamiKur('write');

describe('kural oluşturma — kurum izolasyonu', () => {
  it('geçerli: kendi kurumunun anketi ve birimleriyle taslak ve etkin kural açılır', async () => {
    await olustur({ units: [aBirim1, aBirim2] }, false, 201);
    await olustur({ units: [aBirim2] }, true, 201);
    expect((await kurallar()).map((k) => k.status).sort()).toEqual([
      'active',
      'draft',
    ]);
  });

  it('taslakta yabancı anket: 422 surveyId, kural yazılmaz', async () => {
    const res = await olustur({ surveyId: bAnket }, false, 422);
    expect(res.body).toMatchObject(hata('surveyId'));
    expect(await kurallar()).toEqual([]);
  });

  it('taslakta yabancı birim: 422 units, kural yazılmaz', async () => {
    const res = await olustur({ units: [bBirim] }, false, 422);
    expect(res.body).toMatchObject(hata('units'));
    expect(await kurallar()).toEqual([]);
  });

  it('karışık birim listesi (kendi + tek yabancı): tamamı reddedilir', async () => {
    const res = await olustur(
      { units: [aBirim1, bBirim, aBirim2] },
      false,
      422,
    );
    expect(res.body).toMatchObject(hata('units'));
    expect(await kurallar()).toEqual([]);
  });

  it('etkin kural açarken yabancı anket ya da birim: 422, kural yazılmaz', async () => {
    await olustur({ surveyId: bAnket }, true, 422);
    await olustur({ units: [aBirim1, bBirim] }, true, 422);
    expect(await kurallar()).toEqual([]);
  });

  it('olmayan ya da biçimsiz kimlikler: 500 değil 422', async () => {
    expect(
      (await olustur({ surveyId: '999999999999' }, false, 422)).body,
    ).toMatchObject(hata('surveyId'));
    expect((await olustur({ surveyId: 'abc' }, false, 422)).body).toMatchObject(
      hata('surveyId'),
    );
    expect(
      (await olustur({ units: ['999999999999'] }, false, 422)).body,
    ).toMatchObject(hata('units'));
    expect((await olustur({ units: ['abc'] }, false, 422)).body).toMatchObject(
      hata('units'),
    );
    expect(await kurallar()).toEqual([]);
  });
});

describe('kural güncelleme — kurum izolasyonu', () => {
  it('taslağa yabancı birim/anket yazılamaz; kayıt değişmez', async () => {
    const id = (await olustur({}, false, 201)).body.id as string;
    const once = await kurallar();
    for (const o of [
      { units: [bBirim] },
      { units: [aBirim2, bBirim] },
      { surveyId: bAnket },
    ]) {
      await sunucu
        .put(`/api/automations/${id}`)
        .set('Cookie', oturum)
        .send({ config: kural({ ...o, name: 'Değişti' }), activate: false })
        .expect(422);
    }
    expect(await kurallar()).toEqual(once);
  });

  it('etkinleştirirken yabancı birim: 422, taslak olarak kalır', async () => {
    const id = (await olustur({}, false, 201)).body.id as string;
    const once = await kurallar();
    await sunucu
      .put(`/api/automations/${id}`)
      .set('Cookie', oturum)
      .send({ config: kural({ units: [bBirim] }), activate: true })
      .expect(422);
    expect(await kurallar()).toEqual(once);
  });
});
