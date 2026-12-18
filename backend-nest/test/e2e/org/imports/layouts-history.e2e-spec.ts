// Dosya düzenleri, aktarım geçmişi ve rapor uçları.

import { describe, expect, it } from 'vitest';
import {
  AKTARAN,
  giris,
  onizleme,
  ortamiKur,
  satir,
  sunucu,
  uygula,
} from './ortam.js';

ortamiKur('layouts-history');

describe('dosya düzenleri, geçmiş ve rapor', () => {
  it('düzeni kaydeder, aynı adla ikinci kayıtta üstüne yazar', async () => {
    const oturum = await giris(AKTARAN);
    const govde = {
      name: 'İK dosyası',
      headers: ['Personel No', 'Adı Soyadı'],
      columns: { 'Personel No': 'externalRef', 'Adı Soyadı': 'fullName' },
      values: {},
    };
    const ilk = await sunucu
      .post('/api/imports/layouts')
      .set('Cookie', oturum)
      .send(govde)
      .expect(201);
    expect(ilk.body).toMatchObject({ name: 'İK dosyası' });
    expect(ilk.body.by).toBe('E2E Aktarımcı');

    await sunucu
      .post('/api/imports/layouts')
      .set('Cookie', oturum)
      .send({ ...govde, headers: ['Personel No', 'Adı Soyadı', 'GSM'] })
      .expect(201);

    const liste = await sunucu
      .get('/api/imports/layouts')
      .set('Cookie', oturum)
      .expect(200);
    expect(liste.body).toHaveLength(1);
    expect(liste.body[0].headers).toHaveLength(3);
  });

  it('geçmişte yalnız uygulanmış partiler görünür, rapor satır sonuçlarını verir', async () => {
    const oturum = await giris(AKTARAN);
    const bekleyen = await onizleme(oturum, [satir({ externalRef: 'S-905' })]);
    const p = await onizleme(oturum, [
      satir({ rowNo: 2, externalRef: 'S-906', phone: '0532 000 00 66' }),
      satir({ rowNo: 3, phone: '0212 000 00 00', externalRef: 'S-907' }),
    ]);
    await uygula(oturum, p.id);

    const liste = await sunucu
      .get('/api/imports')
      .set('Cookie', oturum)
      .expect(200);
    const kimlikler = liste.body.map((x: { id: string }) => x.id);
    expect(kimlikler).toContain(p.id);
    // Onaylanmamış önizleme geçmişte yok.
    expect(kimlikler).not.toContain(bekleyen.id);
    expect(liste.body[0]).toMatchObject({
      fileName: 'personel.xlsx',
      by: 'E2E Aktarımcı',
      kind: 'import',
      status: 'partial',
    });

    const rapor = await sunucu
      .get(`/api/imports/${p.id}/report`)
      .set('Cookie', oturum)
      .expect(200);
    expect(rapor.body.rows).toEqual([
      { rowNo: 2, result: 'Eklendi' },
      { rowNo: 3, result: expect.stringContaining('Hata:') },
    ]);
  });
});
