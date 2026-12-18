// Birim pasife alma ve yeniden aktifleştirme kuralları.
import { describe, expect, it } from 'vitest';
import {
  ADMIN,
  binaTuru,
  birimEkle,
  giris,
  kokId,
  ortamiKur,
  sunucu,
  YONETICI,
} from './ortam.js';

ortamiKur('deactivate');

describe('pasife alma', () => {
  it('kök birim pasife alınamaz: 409 UNIT_ROOT', async () => {
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .post(`/api/units/${kokId}/deactivate`)
      .set('Cookie', oturum)
      .expect(409);
    expect(res.body.code).toBe('UNIT_ROOT');
  });

  it('aktif alt birimi olan birim pasife alınamaz: 409 UNIT_NOT_EMPTY', async () => {
    const oturum = await giris(YONETICI);
    const ust = await birimEkle(oturum, { name: 'Dolu Üst', typeId: binaTuru });
    await birimEkle(oturum, { name: 'Dolu Alt', parentId: ust });

    const res = await sunucu
      .post(`/api/units/${ust}/deactivate`)
      .set('Cookie', oturum)
      .expect(409);
    expect(res.body).toMatchObject({
      code: 'UNIT_NOT_EMPTY',
      fields: { children: '1' },
    });
  });

  it('boş birim pasife alınır ve yeniden aktifleştirilir', async () => {
    const oturum = await giris(YONETICI);
    const id = await birimEkle(oturum, { name: 'Boş Birim' });

    await sunucu
      .post(`/api/units/${id}/deactivate`)
      .set('Cookie', oturum)
      .expect(204);
    let kart = await sunucu
      .get(`/api/units/${id}`)
      .set('Cookie', oturum)
      .expect(200);
    expect(kart.body.active).toBe(false);
    expect(kart.body.history[0].text).toBe('Pasife alındı');

    await sunucu
      .post(`/api/units/${id}/reactivate`)
      .set('Cookie', oturum)
      .expect(204);
    kart = await sunucu
      .get(`/api/units/${id}`)
      .set('Cookie', oturum)
      .expect(200);
    expect(kart.body.active).toBe(true);
    expect(kart.body.history[0].text).toBe('Aktifleştirildi');
  });

  it('üstü pasif olan birim aktifleştirilemez: 409 UNIT_PARENT_PASSIVE', async () => {
    const oturum = await giris(YONETICI);
    const ust = await birimEkle(oturum, {
      name: 'Kapanan Şube',
      typeId: binaTuru,
    });
    const alt = await birimEkle(oturum, { name: 'Kapanan Alt', parentId: ust });

    // Sıra önemli: aktif alt birimi olan birim pasife alınamıyor, önce alt kapanır.
    await sunucu
      .post(`/api/units/${alt}/deactivate`)
      .set('Cookie', oturum)
      .expect(204);
    await sunucu
      .post(`/api/units/${ust}/deactivate`)
      .set('Cookie', oturum)
      .expect(204);

    const res = await sunucu
      .post(`/api/units/${alt}/reactivate`)
      .set('Cookie', oturum)
      .expect(409);
    expect(res.body.code).toBe('UNIT_PARENT_PASSIVE');

    // Üst açılınca alt da açılabilir.
    await sunucu
      .post(`/api/units/${ust}/reactivate`)
      .set('Cookie', oturum)
      .expect(204);
    await sunucu
      .post(`/api/units/${alt}/reactivate`)
      .set('Cookie', oturum)
      .expect(204);
  });

  it('birim kalıcı silinemez: DELETE ucu yok (404)', async () => {
    const oturum = await giris(ADMIN);
    const id = await birimEkle(oturum, { name: 'Silinmez' });
    await sunucu.delete(`/api/units/${id}`).set('Cookie', oturum).expect(404);
  });
});
