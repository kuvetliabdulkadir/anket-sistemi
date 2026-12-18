// Kişiyi pasife alma ve yeniden aktifleştirme.
import { describe, expect, it } from 'vitest';
import {
  ortamiKur,
  YONETICI,
  sunucu,
  uretimId,
  pasifBirimId,
  kilitliId,
  disKisiId,
  giris,
  kisiEkle,
  kisiTohumla,
  ham,
  acikAtama,
} from './ortam.js';

ortamiKur('deactivate');

describe('pasife alma ve aktifleştirme', () => {
  it('pasife alınır, listeden düşer, geçmişe Durum satırı yazılır', async () => {
    const oturum = await giris(YONETICI);
    const id = await kisiEkle(oturum);

    await sunucu
      .post(`/api/people/${id}/deactivate`)
      .set('Cookie', oturum)
      .expect(204);
    // İkinci çağrı hata vermez (ekran iki kez tıklamayı sorun etmesin).
    await sunucu
      .post(`/api/people/${id}/deactivate`)
      .set('Cookie', oturum)
      .expect(204);

    const liste = await sunucu
      .get('/api/people')
      .set('Cookie', oturum)
      .expect(200);
    expect(liste.body.items.some((p: { id: string }) => p.id === id)).toBe(
      false,
    );

    const pasifler = await sunucu
      .get('/api/people?status=inactive')
      .set('Cookie', oturum)
      .expect(200);
    expect(pasifler.body.items.some((p: { id: string }) => p.id === id)).toBe(
      true,
    );

    // Birimde artık sayılmaz: açık atama kapanır.
    expect(await acikAtama(id)).toBeNull();

    const gecmis = await sunucu
      .get(`/api/people/${id}/history`)
      .set('Cookie', oturum)
      .expect(200);
    expect(gecmis.body[0]).toMatchObject({
      field: 'Durum',
      from: 'Aktif',
      to: 'Pasif',
    });
  });

  it('KİLİTLİ kayıt pasife alınamaz: 409 PERSON_LOCKED_SOURCE', async () => {
    const oturum = await giris(YONETICI);
    const res = await sunucu
      .post(`/api/people/${kilitliId}/deactivate`)
      .set('Cookie', oturum)
      .expect(409);
    expect(res.body.code).toBe('PERSON_LOCKED_SOURCE');
    expect((await ham(kilitliId)).status).toBe('active');
  });

  it('aktifleştirilir ve birim ataması yeniden açılır', async () => {
    const oturum = await giris(YONETICI);
    const id = await kisiEkle(oturum);
    await sunucu
      .post(`/api/people/${id}/deactivate`)
      .set('Cookie', oturum)
      .expect(204);

    await sunucu
      .post(`/api/people/${id}/reactivate`)
      .set('Cookie', oturum)
      .expect(204);
    expect((await ham(id)).status).toBe('active');
    expect(await acikAtama(id)).toBe(uretimId);

    const gecmis = await sunucu
      .get(`/api/people/${id}/history`)
      .set('Cookie', oturum)
      .expect(200);
    expect(gecmis.body[0]).toMatchObject({
      field: 'Durum',
      from: 'Pasif',
      to: 'Aktif',
    });
  });

  it('numara bu arada başka aktif kişiye geçtiyse 409 PERSON_CONFLICT', async () => {
    const oturum = await giris(YONETICI);
    const id = await kisiEkle(oturum, { phone: '0532 121 00 01' });
    await sunucu
      .post(`/api/people/${id}/deactivate`)
      .set('Cookie', oturum)
      .expect(204);

    // Aynı numara pasif kayıtta engel değil: başkasına verilebilir.
    await kisiEkle(oturum, { firstName: 'Devralan', phone: '0532 121 00 01' });

    const res = await sunucu
      .post(`/api/people/${id}/reactivate`)
      .set('Cookie', oturum)
      .expect(409);
    expect(res.body.code).toBe('PERSON_CONFLICT');
    expect((await ham(id)).status).toBe('passive');
  });

  it('birimi pasif olan kişi aktifleştirilemez: 409 PERSON_UNIT_PASSIVE', async () => {
    const oturum = await giris(YONETICI);
    const id = await kisiTohumla({
      unitId: pasifBirimId,
      firstName: 'Kapalı',
      lastName: 'Şubeli',
      phone: '+905556660066',
      passive: true,
    });

    const res = await sunucu
      .post(`/api/people/${id}/reactivate`)
      .set('Cookie', oturum)
      .expect(409);
    expect(res.body.code).toBe('PERSON_UNIT_PASSIVE');
  });

  it('kapsam dışı kişi pasife alınamaz: 404', async () => {
    const oturum = await giris(YONETICI);
    await sunucu
      .post(`/api/people/${disKisiId}/deactivate`)
      .set('Cookie', oturum)
      .expect(404);
    expect((await ham(disKisiId)).status).toBe('active');
  });
});
