// Genel Bakış: özet göstergeleri
import { describe, expect, it } from 'vitest';
import { cerez } from '../../../helpers/e2e.js';
import {
  IZLEYICI,
  PAROLA,
  SAHIP,
  YETKISIZ,
  anket,
  govde,
  sunucu,
  ortamiKur,
} from './ortam.js';

ortamiKur('ozet');

describe('Genel Bakış: özet göstergeleri', () => {
  it('sahip: KPI kohort toplamı, kilitli anket, önceki dönem', async () => {
    // Aktif = yayındaki kendi anketleri (anket listesi gibi): yalnız planlı gönderimi olan S3 de sayılır
    expect(await govde(SAHIP, 'summary?period=30d')).toEqual({
      activeSurveys: { value: 3, previous: 0 },
      invitesSent: { value: 10, previous: null },
      avgParticipation: { value: 50, previous: null },
      lockedSurveys: 1,
      hasAnySurvey: true,
    });
  });

  it('kapsamı A olan izleyici: yalnız A davetleri; S2 yok', async () => {
    const s = await govde(IZLEYICI, 'summary');
    // Kapsamdaki başkasının anketi "Aktif anketlerim"e girmez (davet/katılım sayılarına girer)
    expect(s).toMatchObject({
      activeSurveys: { value: 0 },
      lockedSurveys: 0,
      invitesSent: { value: 4 },
      avgParticipation: { value: 50 },
      hasAnySurvey: true,
    });
    expect(
      (await govde(IZLEYICI, 'trend-options')).map((x: { id: string }) => x.id),
    ).toEqual([anket.S1]);
    expect(await govde(IZLEYICI, `trend?scope=${anket.S2}`, 404)).toMatchObject(
      { code: 'SURVEY_NOT_FOUND' },
    );
    expect(await govde(IZLEYICI, 'upcoming')).toEqual([]);
    expect((await govde(IZLEYICI, 'recent-waves'))[0]).toMatchObject({
      recipients: 4,
    });
  });

  it('"Aktif anketlerim" KPI, yanındaki liste kartıyla (/anketler?durum=aktif) aynı sayıyı verir', async () => {
    // Regresyon: KPI kapsamdaki başkasının anketlerini de sayıyordu, liste kartı yalnız kendi anketlerini
    for (const email of [SAHIP, IZLEYICI]) {
      const oturum = cerez(
        await sunucu
          .post('/api/auth/login')
          .send({ email, password: PAROLA })
          .expect(200),
      );
      const ozet = (
        await sunucu
          .get('/api/dashboard/summary')
          .set('Cookie', oturum)
          .expect(200)
      ).body;
      const liste = (
        await sunucu
          .get('/api/surveys/search?status=active')
          .set('Cookie', oturum)
          .expect(200)
      ).body;
      expect(ozet.activeSurveys.value, email).toBe(liste.counts.active);
      expect(ozet.activeSurveys.value, email).toBe(liste.items.length);
    }
  });

  it('rapor izni ve anketi olmayan: boş pano (karşılama)', async () => {
    expect(await govde(YETKISIZ, 'summary')).toMatchObject({
      activeSurveys: { value: 0 },
      invitesSent: { value: 0 },
      hasAnySurvey: false,
    });
  });
});
