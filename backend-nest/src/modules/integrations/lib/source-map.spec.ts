import { describe, expect, it } from 'vitest';
import {
  alanOku,
  birimSatirlari,
  kisiSatirlari,
  listeCikar,
  VARSAYILAN_BIRIM_ALANLARI,
  VARSAYILAN_KISI_ALANLARI,
} from './source-map.js';

describe('source-map', () => {
  it('listeCikar: dizi veya items/data/results zarfını çıkarır; geçersizse null', () => {
    expect(listeCikar([1, 2])).toEqual([1, 2]);
    expect(listeCikar({ items: ['a'] })).toEqual(['a']);
    expect(listeCikar({ data: ['b'] })).toEqual(['b']);
    expect(listeCikar({ results: ['c'] })).toEqual(['c']);
    expect(listeCikar({ other: [] })).toBeNull();
    expect(listeCikar('metin')).toBeNull();
  });

  it('alanOku: noktalı yolları izler, sayıları metne çevirir, eksikse boş döner', () => {
    const r = { birim: { kod: ' KDK ' }, yas: 34, bos: null };
    expect(alanOku(r, 'birim.kod')).toBe('KDK');
    expect(alanOku(r, 'yas')).toBe('34');
    expect(alanOku(r, 'birim.yok')).toBe('');
    expect(alanOku(r, 'bos')).toBe('');
    expect(alanOku(r, '')).toBe('');
  });

  it('kisiSatirlari: birim kodunu normRef ile eşler, tür boşsa varsayılanı kullanır', () => {
    const birimler = new Map([['KDK', '101']]);
    const satirlar = kisiSatirlari(
      [
        { firstName: 'Ayşe', lastName: 'Yılmaz', phone: '05551112233', externalRef: 'E1', unitCode: ' kdk ', email: 'a@b.c' },
        { firstName: 'Ali', lastName: 'Kaya', phone: '05551112244', externalRef: 'E2', unitCode: 'YOK', type: 'customer' },
      ],
      VARSAYILAN_KISI_ALANLARI,
      birimler,
      'employee',
    );
    expect(satirlar[0]).toMatchObject({ rowNo: 1, unit: '101', unitRaw: 'kdk', type: 'employee', email: 'a@b.c' });
    expect(satirlar[1]).toMatchObject({ rowNo: 2, unit: '', unitRaw: 'YOK', type: 'customer' });
  });

  it('birimSatirlari: tür boşsa varsayılan birim türünü atar', () => {
    const satirlar = birimSatirlari(
      [{ code: 'B1', name: 'Şube 1', parentCode: 'KOK' }],
      VARSAYILAN_BIRIM_ALANLARI,
      'sube',
    );
    expect(satirlar[0]).toMatchObject({ rowNo: 1, code: 'B1', name: 'Şube 1', parentRef: 'KOK', typeRaw: 'sube' });
  });
});
