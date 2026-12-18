// Olmayan birim üzerindeki işlemlerin 404 dönmesi.
import { describe, expect, it } from 'vitest';
import {
  departmanTuru,
  giris,
  kokId,
  ortamiKur,
  sunucu,
  YONETICI,
} from './ortam.js';

ortamiKur('not-found');

describe('olmayan birim', () => {
  const YOK = '999999999';

  it('güncelleme, taşıma, pasife alma ve aktifleştirme 404 döner', async () => {
    const oturum = await giris(YONETICI);
    // İstekler tek tek kurulur: supertest nesnesini önceden yaratıp sonra beklemek
    // bağlantıyı bozuyor.
    const govde = {
      name: 'Yok',
      typeId: departmanTuru,
      parentId: kokId,
      code: '',
      address: '',
      city: '',
      contact: '',
    };

    const guncelle = await sunucu
      .put(`/api/units/${YOK}`)
      .set('Cookie', oturum)
      .send(govde)
      .expect(404);
    expect(guncelle.body.code).toBe('UNIT_NOT_FOUND');

    for (const yol of [
      `/api/units/${YOK}/move`,
      `/api/units/${YOK}/deactivate`,
      `/api/units/${YOK}/reactivate`,
    ]) {
      const res = await sunucu
        .post(yol)
        .set('Cookie', oturum)
        .send(yol.endsWith('/move') ? { parentId: kokId } : {})
        .expect(404);
      expect(res.body.code, yol).toBe('UNIT_NOT_FOUND');
    }
  });
});
