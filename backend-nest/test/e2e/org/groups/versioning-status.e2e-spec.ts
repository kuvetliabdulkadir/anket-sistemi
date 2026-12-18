// Gruplarda sürüm damgası, pasif grup ve durum değiştirme.
import { describe, expect, it } from 'vitest';
import {
  YONETICI,
  giris,
  govde,
  grupEkle,
  kisiEkle,
  kokId,
  ortamiKur,
  pool,
  sunucu,
} from './ortam.js';

ortamiKur('surum-durum');

describe('eşzamanlı kaydetme', () => {
  it('sürüm her yazmada değişir', async () => {
    const oturum = await giris(YONETICI);
    const { id, version } = await grupEkle(oturum);

    const res = await sunucu
      .put(`/api/groups/${id}`)
      .set('Cookie', oturum)
      .send(govde({ name: 'Yeni Ad', version }))
      .expect(200);

    expect(res.body.name).toBe('Yeni Ad');
    expect(res.body.version).not.toBe(version);
  });

  it('eskiyen sürümle kaydetmek 409 döner ve hiçbir şey yazılmaz', async () => {
    const oturum = await giris(YONETICI);
    const { id, version } = await grupEkle(oturum);

    // Birinci yönetici kaydeder
    await sunucu
      .put(`/api/groups/${id}`)
      .set('Cookie', oturum)
      .send(govde({ name: 'Birinci Yazdı', version }))
      .expect(200);

    // İkinci yönetici elindeki ESKİ sürümle kaydetmeye çalışır
    const res = await sunucu
      .put(`/api/groups/${id}`)
      .set('Cookie', oturum)
      .send(govde({ name: 'İkinci Yazdı', version }))
      .expect(409);
    expect(res.body).toMatchObject({ code: 'GROUP_VERSION' });

    const son = await sunucu
      .get(`/api/groups/${id}`)
      .set('Cookie', oturum)
      .expect(200);
    expect(son.body.name).toBe('Birinci Yazdı');
  });

  it('aynı sürümle gelen iki eşzamanlı kayıttan yalnız biri geçer', async () => {
    const oturum = await giris(YONETICI);
    const { id, version } = await grupEkle(oturum);

    // İkisi de aynı anda, aynı sürümle: satır kilidi sıraya dizer, ikincisi 409 alır.
    const sonuclar = await Promise.all([
      sunucu
        .put(`/api/groups/${id}`)
        .set('Cookie', oturum)
        .send(govde({ name: 'A Yazdı', version })),
      sunucu
        .put(`/api/groups/${id}`)
        .set('Cookie', oturum)
        .send(govde({ name: 'B Yazdı', version })),
    ]);

    const kodlar = sonuclar.map((r) => r.status).sort();
    expect(kodlar).toEqual([200, 409]);
  });

  it('sürüm gönderilmezse denetim yapılmaz (eski istemciler kırılmaz)', async () => {
    const oturum = await giris(YONETICI);
    const { id } = await grupEkle(oturum);

    await sunucu
      .put(`/api/groups/${id}`)
      .set('Cookie', oturum)
      .send(govde({ name: 'Sürümsüz' }))
      .expect(200);
  });
});

describe('pasif grup', () => {
  it('pasif gruba üye eklenemez, çıkarılabilir', async () => {
    const oturum = await giris(YONETICI);
    const kisiId = await kisiEkle(oturum, 'Pasif', '0532 303 00 01');
    const { id } = await grupEkle(oturum, { memberIds: [kisiId] });

    await sunucu
      .post(`/api/groups/${id}/deactivate`)
      .set('Cookie', oturum)
      .expect(204);

    const ekleme = await sunucu
      .post(`/api/groups/${id}/members`)
      .set('Cookie', oturum)
      .send({ ids: [kisiId] })
      .expect(409);
    expect(ekleme.body).toMatchObject({ code: 'GROUP_PASSIVE' });

    // Çıkarma serbest: pasif gruptan temizlik yapmak zararsız (uç 204 döner)
    await sunucu
      .post(`/api/groups/${id}/members/remove`)
      .set('Cookie', oturum)
      .send({ ids: [kisiId] })
      .expect(204);

    const uyelik = await pool.query(
      'SELECT 1 FROM people.group_members WHERE group_id = $1 AND person_id = $2',
      [id, kisiId],
    );
    expect(uyelik.rowCount).toBe(0);
  });

  it('dinamik grupta üye listesi elle değiştirilemez', async () => {
    const oturum = await giris(YONETICI);
    const kisiId = await kisiEkle(oturum, 'Dinamik', '0532 303 00 02');
    const { id } = await grupEkle(oturum, {
      name: 'Dinamik Grup',
      kind: 'dynamic',
      rules: [{ field: 'unit', op: 'under', value: kokId }],
    });

    const res = await sunucu
      .post(`/api/groups/${id}/members`)
      .set('Cookie', oturum)
      .send({ ids: [kisiId] })
      .expect(409);
    expect(res.body).toMatchObject({ code: 'GROUP_NOT_STATIC' });
  });
});

describe('durum değiştirme', () => {
  it('zaten pasif grubu yeniden pasife almak hata değil', async () => {
    const oturum = await giris(YONETICI);
    const { id } = await grupEkle(oturum);

    await sunucu
      .post(`/api/groups/${id}/deactivate`)
      .set('Cookie', oturum)
      .expect(204);
    // Ekranın iki kez tıklanması hata sayılmaz: ikinci istek de sessizce başarı
    await sunucu
      .post(`/api/groups/${id}/deactivate`)
      .set('Cookie', oturum)
      .expect(204);

    await sunucu
      .post(`/api/groups/${id}/activate`)
      .set('Cookie', oturum)
      .expect(204);
    const son = await sunucu
      .get(`/api/groups/${id}`)
      .set('Cookie', oturum)
      .expect(200);
    expect(son.body.active).toBe(true);
  });

  it('aynı adla ikinci grup açılamaz', async () => {
    const oturum = await giris(YONETICI);
    await grupEkle(oturum, { name: 'Tek Olmalı' });

    const res = await sunucu
      .post('/api/groups')
      .set('Cookie', oturum)
      .send(govde({ name: 'Tek Olmalı' }))
      .expect(409);
    expect(res.body.code).toBe('GROUP_NAME_TAKEN');
  });
});
