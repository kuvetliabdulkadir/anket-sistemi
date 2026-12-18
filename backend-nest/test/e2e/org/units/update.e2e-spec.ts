// Birim düzenleme: alan değişiklikleri, geçmiş satırları ve olmayan birimde 404.
import { describe, expect, it } from 'vitest';
import {
  binaTuru,
  birimEkle,
  giris,
  govde,
  ortamiKur,
  sunucu,
  YONETICI,
  departmanTuru,
  kokId,
} from './ortam.js';

ortamiKur('update');

describe('birim düzenleme', () => {
  it('ad değişince geçmişe satır düşer', async () => {
    const oturum = await giris(YONETICI);
    const id = await birimEkle(oturum, { name: 'Eski Ad' });

    const res = await sunucu
      .put(`/api/units/${id}`)
      .set('Cookie', oturum)
      .send(govde({ name: 'Yeni Ad', contact: 'Ayşe' }))
      .expect(200);

    expect(res.body.name).toBe('Yeni Ad');
    expect(res.body.contact).toBe('Ayşe');
    // Geçmiş yeniden eskiye sıralı: en üstteki son olay.
    expect(res.body.history[0].text).toBe('"Eski Ad" → "Yeni Ad"');
    expect(res.body.history[0].by).toBe('E2E Birim Düzenleyici');
  });

  it('tür değişince geçmişe tür satırı düşer', async () => {
    const oturum = await giris(YONETICI);
    const id = await birimEkle(oturum, { name: 'Tür Değişecek' });

    const res = await sunucu
      .put(`/api/units/${id}`)
      .set('Cookie', oturum)
      .send(govde({ name: 'Tür Değişecek', typeId: binaTuru }))
      .expect(200);

    expect(res.body.typeId).toBe(binaTuru);
    expect(res.body.history[0].text).toBe('Tür: E2E Departman → E2E Bina');
  });

  it('yalnız adres değişince geçmişe satır düşmez', async () => {
    const oturum = await giris(YONETICI);
    const id = await birimEkle(oturum, { name: 'Adresli' });

    const res = await sunucu
      .put(`/api/units/${id}`)
      .set('Cookie', oturum)
      .send(govde({ name: 'Adresli', address: 'Yeni adres' }))
      .expect(200);

    expect(res.body.address).toBe('Yeni adres');
    expect(res.body.history).toHaveLength(1);
    expect(res.body.history[0].text).toBe('Birim oluşturuldu');
  });

  it('olmayan birim 404 UNIT_NOT_FOUND', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .put('/api/units/999999')
      .set('Cookie', oturum)
      .send(govde({ name: 'Yok' }))
      .expect(404);
    expect(res.body.code).toBe('UNIT_NOT_FOUND');
  });
});

describe('olmayan birim üzerinde işlemler', () => {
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
