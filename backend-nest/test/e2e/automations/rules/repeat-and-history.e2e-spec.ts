// Kaçıncı tekrar süzgeci ve geçmiş yükleme (kurala uygulanmaz, SMS gitmez).
import { describe, expect, it } from 'vitest';
import {
  ortamiKur,
  TEL_A,
  TEL_C,
  sunucu,
  oturum,
  bugun,
  kural,
  olustur,
  iceAktar,
} from './ortam.js';

ortamiKur('repeat-and-history');

describe('kaçıncı tekrar süzgeci ve geçmiş yükleme', () => {
  const gunOnce = (n: number) =>
    new Date(Date.parse(bugun()) - n * 86_400_000).toISOString().slice(0, 10);
  const gecmis = (rows: object[]) =>
    sunucu
      .post('/api/settings/events/import')
      .set('Cookie', oturum)
      .send({ eventType: 'sale_completed', rows, historyOnly: true });
  const sonuclar = async (id: string) =>
    Object.fromEntries(
      (
        await sunucu
          .get(`/api/automations/${id}/events`)
          .set('Cookie', oturum)
          .expect(200)
      ).body.map(
        (x: {
          customer: string;
          result: string;
          skipReason: string | null;
        }) => [x.customer, x.skipReason ?? x.result],
      ),
    );

  it('geçmiş yükleme kurala uygulanmaz, SMS gitmez', async () => {
    const id = await olustur();
    const r = (
      await gecmis([
        { phone: TEL_A, name: 'Ayla', dealer: 'KDK', date: gunOnce(30) },
      ]).expect(200)
    ).body;
    expect(r).toMatchObject({ accepted: 1, matchedRules: 0 });
    expect(
      (
        await sunucu
          .get(`/api/automations/${id}/events`)
          .set('Cookie', oturum)
          .expect(200)
      ).body,
    ).toEqual([]);
  });

  it('yalnız ilk / tekrar edenler / son N gün içinde sayım', async () => {
    const ilk = await olustur({
      name: 'İlk',
      occurrence: { min: 1, max: 1, withinDays: null, sameCategory: false },
    });
    const tekrar = await olustur({
      name: 'Tekrar',
      frequencyDays: null,
      recentDays: null,
      occurrence: { min: 2, max: null, withinDays: null, sameCategory: false },
    });
    const yakin = await olustur({
      name: 'Son 10 gün',
      frequencyDays: null,
      recentDays: null,
      occurrence: { min: 2, max: null, withinDays: 10, sameCategory: false },
    });
    // Ayla'nın 30 gün önce bir alışverişi var (geçmiş); Cem ilk kez geliyor
    await gecmis([
      { phone: TEL_A, name: 'Ayla', dealer: 'KDK', date: gunOnce(30) },
    ]).expect(200);
    await iceAktar([
      { phone: TEL_A, name: 'Ayla', dealer: 'KDK', date: bugun() },
      { phone: TEL_C, name: 'Cem Yeni', dealer: 'KDK', date: bugun() },
    ]).expect(200);

    expect(await sonuclar(ilk)).toEqual({
      // Kaçıncı tekrar adımında atlanan olayda kişi aranmaz: olaydaki ad görünür
      Ayla: 'filter',
      'Cem Yeni': 'planned',
    });
    expect(await sonuclar(tekrar)).toEqual({
      'Ayla Müşteri': 'planned',
      'Cem Yeni': 'filter',
    });
    // 30 gün önceki alışveriş son 10 güne girmez: Ayla bu pencerede 1. kez → aralık dışı
    expect(await sonuclar(yakin)).toEqual({
      Ayla: 'filter',
      'Cem Yeni': 'filter',
    });
  });

  it('bozuk aralık reddedilir', async () => {
    const r = await sunucu
      .post('/api/automations')
      .set('Cookie', oturum)
      .send({
        config: kural({
          occurrence: { min: 3, max: 1, withinDays: null, sameCategory: false },
        }),
        activate: false,
      })
      .expect(422);
    expect(r.body.fields).toEqual({ occurrence: 'range' });
  });
});
