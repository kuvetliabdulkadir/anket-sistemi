// keys.ts testleri: alt anahtar türetme ve kör indeks.
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { blindIndex, deriveKey } from './keys.js';

const anaAnahtar = Buffer.alloc(32, 7); // sabit: aynı girdi aynı çıktıyı vermeli

describe('deriveKey', () => {
  it('32 baytlık alt anahtar üretir', () => {
    expect(deriveKey(anaAnahtar, 'phone-enc')).toHaveLength(32);
  });

  it('aynı ana anahtar + aynı etiket her zaman aynı sonucu verir', () => {
    expect(deriveKey(anaAnahtar, 'phone-bidx')).toEqual(deriveKey(anaAnahtar, 'phone-bidx'));
  });

  it('etiketler farklıysa alt anahtarlar da farklıdır', () => {
    expect(deriveKey(anaAnahtar, 'phone-enc')).not.toEqual(deriveKey(anaAnahtar, 'phone-bidx'));
  });

  it('ana anahtar değişince alt anahtar değişir', () => {
    expect(deriveKey(anaAnahtar, 'phone-enc')).not.toEqual(deriveKey(randomBytes(32), 'phone-enc'));
  });
});

describe('blindIndex', () => {
  const anahtar = deriveKey(anaAnahtar, 'phone-bidx');

  it('aynı numara için aynı değeri üretir (tekrar kontrolü buna dayanıyor)', () => {
    expect(blindIndex('+905321234567', anahtar)).toEqual(blindIndex('+905321234567', anahtar));
  });

  it('farklı numaralar için farklı değer üretir', () => {
    expect(blindIndex('+905321234567', anahtar)).not.toEqual(blindIndex('+905321234568', anahtar));
  });

  it('anahtar değişince değer değişir (anahtarsız özet değil)', () => {
    const baska = deriveKey(randomBytes(32), 'phone-bidx');
    expect(blindIndex('+905321234567', anahtar)).not.toEqual(blindIndex('+905321234567', baska));
  });
});
