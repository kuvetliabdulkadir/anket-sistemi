// Pasife alma: aktarımda dosyada olmayanları ve Excel ile pasife alma sihirbazını kapsar.

import { describe, expect, it } from 'vitest';
import {
  AKTARAN,
  denetim,
  disBirimId,
  gecmis,
  giris,
  ham,
  kilitliId,
  kisiTohumla,
  kokId,
  mevcutId,
  onizleme,
  ortamiKur,
  satir,
  satisId,
  sunucu,
  uretimId,
  uygula,
} from './ortam.js';

ortamiKur('deactivate');

describe('dosyada olmayanları pasife alma', () => {
  it('sayıyı kilitli kayıtları saymadan verir', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [satir()]);

    const res = await sunucu
      .get(`/api/imports/${p.id}/missing?unitId=${kokId}&type=`)
      .set('Cookie', oturum)
      .expect(200);

    // Kurguda iki kişi var: mevcut (dosyada yok) ve kilitli (entegrasyon, sayılmaz).
    expect(res.body.count).toBe(1);
  });

  it('onaylanırsa dosyada olmayanı pasife alır, entegrasyon kaydına dokunmaz', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [satir()]);
    const sonuc = await uygula(oturum, p.id, {
      deactivateMissing: { unitId: kokId, type: '' },
    });

    expect(sonuc).toMatchObject({ added: 1, deactivated: 1 });
    expect((await ham(mevcutId)).status).toBe('passive');
    expect((await ham(kilitliId)).status).toBe('active');

    const g = await gecmis(mevcutId);
    expect(g.at(-1)).toMatchObject({
      field: 'status',
      old_value: 'active',
      new_value: 'passive',
    });
    expect(g.at(-1)!.reason).toContain('dosyada yok');
  });

  it('onaylanmazsa kimse pasife alınmaz', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [satir()]);
    const sonuc = await uygula(oturum, p.id);

    expect(sonuc.deactivated).toBe(0);
    expect((await ham(mevcutId)).status).toBe('active');
  });
});

describe('Excel ile pasife alma sihirbazı', () => {
  it('bulunamayan, zaten pasif, kilitli ve dosyada tekrar eden satırları ayırır', async () => {
    const oturum = await giris(AKTARAN);
    const pasifId = await kisiTohumla({
      unitId: uretimId,
      firstName: 'Zaten',
      lastName: 'Pasif',
      phone: '+905551230003',
      externalRef: 'S-PAS',
      passive: true,
    });
    expect(pasifId).toBeTruthy();

    const res = await sunucu
      .post('/api/imports/deactivate/preview')
      .set('Cookie', oturum)
      .send({
        fileName: 'ayrilanlar.xlsx',
        key: 'externalRef',
        values: [
          { rowNo: 2, value: 'S-100' }, // pasife alınacak
          { rowNo: 3, value: 'S-100' }, // dosyada tekrar
          { rowNo: 4, value: 'YOK-1' }, // bulunamadı
          { rowNo: 5, value: 'ENT001' }, // entegrasyon: kaynağında kapatılmalı
          { rowNo: 6, value: 'S-PAS' }, // zaten pasif
        ],
      })
      .expect(200);

    expect(res.body.toDeactivate).toEqual([
      { rowNo: 2, name: 'Ahmet Yılmaz', unit: 'Üretim' },
    ]);
    expect(res.body.duplicateInFile).toEqual([{ rowNo: 3, value: 'S-100' }]);
    expect(res.body.notFound).toEqual([{ rowNo: 4, value: 'YOK-1' }]);
    expect(res.body.lockedSource).toEqual([
      { rowNo: 5, name: 'Kilitli Kayıt' },
    ]);
    expect(res.body.alreadyInactive).toBe(1);

    const uygulandi = await sunucu
      .post(`/api/imports/deactivate/${res.body.id}/commit`)
      .set('Cookie', oturum)
      .set('Idempotency-Key', 'pasife-al-1')
      .expect(200);

    expect(uygulandi.body).toEqual({ deactivated: 1 });
    expect((await ham(mevcutId)).status).toBe('passive');
    expect((await denetim('person.bulkDeactivate'))[0]?.meta).toMatchObject({
      deactivated: 1,
    });
  });

  it('ada göre eşleştirir: tek kişi uyuyorsa pasife alır', async () => {
    const oturum = await giris(AKTARAN);
    const res = await sunucu
      .post('/api/imports/deactivate/preview')
      .set('Cookie', oturum)
      .send({
        fileName: 'ayrilanlar.xlsx',
        key: 'name',
        values: [{ rowNo: 2, value: 'ahmet yilmaz' }], // Türkçe harf ve büyük/küçük duyarsız
      })
      .expect(200);

    expect(res.body.toDeactivate).toEqual([
      { rowNo: 2, name: 'Ahmet Yılmaz', unit: 'Üretim' },
    ]);
    expect(res.body.ambiguous).toEqual([]);

    const uygulandi = await sunucu
      .post(`/api/imports/deactivate/${res.body.id}/commit`)
      .set('Cookie', oturum)
      .set('Idempotency-Key', 'ada-gore-1')
      .expect(200);
    expect(uygulandi.body).toEqual({ deactivated: 1 });
    expect((await ham(mevcutId)).status).toBe('passive');
  });

  it('aynı ada iki kişi uyuyorsa PASİFE ALMAZ, belirsiz listesine koyar', async () => {
    const oturum = await giris(AKTARAN);
    const ikizId = await kisiTohumla({
      unitId: satisId,
      firstName: 'Ahmet',
      lastName: 'Yılmaz',
      phone: '+905551230009',
      externalRef: 'S-IKIZ',
    });

    const res = await sunucu
      .post('/api/imports/deactivate/preview')
      .set('Cookie', oturum)
      .send({
        fileName: 'ayrilanlar.xlsx',
        key: 'name',
        values: [{ rowNo: 2, value: 'Ahmet Yılmaz' }],
      })
      .expect(200);

    expect(res.body.toDeactivate).toEqual([]);
    expect(res.body.ambiguous).toHaveLength(1);
    expect(
      res.body.ambiguous[0].matches.map((m: { unit: string }) => m.unit).sort(),
    ).toEqual(['Satış', 'Üretim']);

    // Uygulanacak satır yok: ikisi de aktif kalır.
    const uygulandi = await sunucu
      .post(`/api/imports/deactivate/${res.body.id}/commit`)
      .set('Cookie', oturum)
      .set('Idempotency-Key', 'belirsiz-1')
      .expect(200);
    expect(uygulandi.body).toEqual({ deactivated: 0 });
    expect((await ham(mevcutId)).status).toBe('active');
    expect((await ham(ikizId)).status).toBe('active');
  });

  it('birim kolonu belirsizliği çözer', async () => {
    const oturum = await giris(AKTARAN);
    await kisiTohumla({
      unitId: satisId,
      firstName: 'Ahmet',
      lastName: 'Yılmaz',
      phone: '+905551230010',
      externalRef: 'S-IKIZ2',
    });

    const res = await sunucu
      .post('/api/imports/deactivate/preview')
      .set('Cookie', oturum)
      .send({
        fileName: 'ayrilanlar.xlsx',
        key: 'name',
        values: [{ rowNo: 2, value: 'Ahmet Yılmaz', unit: 'Üretim' }],
      })
      .expect(200);

    expect(res.body.ambiguous).toEqual([]);
    expect(res.body.toDeactivate).toEqual([
      { rowNo: 2, name: 'Ahmet Yılmaz', unit: 'Üretim' },
    ]);
  });

  it('ada göre eşleştirmede kapsam dışı kişi bulunamadı sayılır', async () => {
    const oturum = await giris(AKTARAN);
    await kisiTohumla({
      unitId: disBirimId,
      firstName: 'Dışarıdaki',
      lastName: 'Kişi',
      phone: '+905551230011',
      externalRef: 'S-DIS',
    });

    const res = await sunucu
      .post('/api/imports/deactivate/preview')
      .set('Cookie', oturum)
      .send({
        fileName: 'ayrilanlar.xlsx',
        key: 'name',
        values: [{ rowNo: 2, value: 'Dışarıdaki Kişi' }],
      })
      .expect(200);

    expect(res.body.notFound).toEqual([{ rowNo: 2, value: 'Dışarıdaki Kişi' }]);
    expect(res.body.toDeactivate).toEqual([]);
  });
});
