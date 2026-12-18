// Kurumlar arası izolasyon, okuma: B kurumunun süper yöneticisi ve API anahtarı A kurumunun
// nesnelerini id'siyle okuyamaz; listelerde de görmez.
import { describe, expect, it } from 'vitest';
import { cerez } from '../../../helpers/e2e.js';
import {
  ADMIN_A,
  PAROLA,
  REDDEDILEN,
  a,
  anahtarB,
  ortamiKur,
  oturumB,
  sunucu,
} from './ortam.js';

ortamiKur('read');

describe('B kurumunun süper yöneticisi A kurumunun nesnelerini OKUYAMAZ', () => {
  const okumalar = (): [string, string][] => [
    ['birim', `/api/units/${a.birim}`],
    ['kişi', `/api/people/${a.kisi}`],
    ['kişi geçmişi', `/api/people/${a.kisi}/history`],
    ['grup', `/api/groups/${a.grup}`],
    ['anket', `/api/surveys/${a.anket}`],
    ['anket ayrıntısı', `/api/surveys/${a.anket}/detail`],
    ['rapor', `/api/reports/${a.anket}`],
    ['rapor soruları', `/api/reports/${a.anket}/questions`],
    ['rapor yorumları', `/api/reports/${a.anket}/comments`],
    ['rapor cevaplayanları', `/api/reports/${a.anket}/respondents`],
    ['dalga', `/api/waves/${a.dalga}`],
    ['dalga alıcıları', `/api/waves/${a.dalga}/recipients`],
    ['aksiyon', `/api/actions/${a.aksiyon}`],
    ['içe aktarma raporu', `/api/imports/${a.parti}/report`],
    ['yönetici etkinliği', `/api/managers/${a.admin}/activity`],
  ];

  // Yol yanlışsa 404 boşa geçerdi: aynı uçlar A'nın kendi oturumuyla açılabilmeli
  it('(denetim) aynı uçlar A kurumunun kendi yöneticisine açılır', async () => {
    const oturumA = cerez(
      await sunucu
        .post('/api/auth/login')
        .send({ email: ADMIN_A, password: PAROLA })
        .expect(200),
    );
    const kapali: string[] = [];
    for (const [ad, yol] of okumalar()) {
      const res = await sunucu.get(yol).set('Cookie', oturumA);
      if (res.status === 404)
        kapali.push(
          `${ad} ${yol} → ${res.status} ${JSON.stringify(res.body).slice(0, 80)}`,
        );
    }
    expect(kapali).toEqual([]);
  });

  it('her okuma ucu reddeder ve A verisini döndürmez', async () => {
    const sizan: string[] = [];
    for (const [ad, yol] of okumalar()) {
      const res = await sunucu.get(yol).set('Cookie', oturumB);
      const govde = JSON.stringify(res.body);
      if (
        !REDDEDILEN.includes(res.status) ||
        /Ayşe|A Anketi|A Merkez|A Grubu|A Aksiyonu|A Dalga/.test(govde)
      )
        sizan.push(`${ad} ${yol} → ${res.status}`);
    }
    expect(sizan).toEqual([]);
  });

  it('listelerde A kurumunun nesneleri görünmez', async () => {
    const listeler = [
      '/api/people',
      '/api/units',
      '/api/groups',
      '/api/surveys',
      '/api/actions',
      '/api/message-templates',
    ];
    const sizan: string[] = [];
    for (const yol of listeler) {
      const res = await sunucu.get(yol).set('Cookie', oturumB);
      if (
        /Ayşe|A Anketi|A Merkez|A Grubu|A Aksiyonu|A Şablon/.test(
          JSON.stringify(res.body),
        )
      )
        sizan.push(`${yol} → ${res.status}`);
    }
    expect(sizan).toEqual([]);
  });
});

describe('B kurumunun API anahtarı A kurumunun verisine ulaşamaz', () => {
  it('A aksiyonu id ile 404, listede yok', async () => {
    const tek = await sunucu
      .get(`/api/external/actions/${a.aksiyon}`)
      .set('Authorization', `Bearer ${anahtarB}`);
    expect(tek.status).toBe(404);
    const liste = await sunucu
      .get('/api/external/actions')
      .set('Authorization', `Bearer ${anahtarB}`)
      .expect(200);
    expect(JSON.stringify(liste.body)).not.toContain('A Aksiyonu');
  });
});
