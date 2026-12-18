// text.ts testleri. Buradaki kuralların frontend ile aynı olması şart
// (frontend/packages/api/src/mock/data/normalize.ts): ekran "bu ad zaten var" dediğinde
// sunucu da aynı kararı vermeli. Örnekler o dosyadaki kurallardan alındı.
import { describe, expect, it } from 'vitest';
import { basHarfBuyuk, fold, normRef, squash, titleCase, trLower } from './text.js';

describe('titleCase', () => {
  it('Türkçe kurala göre baş harfleri büyütür', () => {
    expect(titleCase('aHMET yILMAZ')).toBe('Ahmet Yılmaz');
  });

  it('I ve İ ayrımını korur', () => {
    expect(titleCase('ışıl IŞIK')).toBe('Işıl Işık');
    expect(titleCase('İNCİ ileri')).toBe('İnci İleri');
  });

  it('fazla boşlukları sadeleştirir', () => {
    expect(titleCase('  ali   veli  ')).toBe('Ali Veli');
  });
});

describe('squash', () => {
  it('baş/son boşluğu atar, aradakileri teke indirir', () => {
    expect(squash('  Üretim   Müdürlüğü  ')).toBe('Üretim Müdürlüğü');
  });

  it('yalnız boşluktan oluşan metni boşaltır', () => {
    expect(squash('   ')).toBe('');
  });
});

describe('trLower', () => {
  it('Türkçe kurala göre küçültür: I → ı, İ → i', () => {
    expect(trLower('IŞIK')).toBe('ışık');
    expect(trLower('İSTANBUL')).toBe('istanbul');
  });
});

describe('fold', () => {
  it('Türkçe karakter farkını yok sayar', () => {
    expect(fold('Ayşe')).toBe(fold('Ayse'));
    expect(fold('Çiğdem')).toBe('cigdem');
    expect(fold('ÖĞÜT')).toBe('ogut');
  });

  it('büyük/küçük harf farkını yok sayar', () => {
    expect(fold('Bayi İzmir')).toBe(fold('BAYİ IZMIR'));
  });

  it('farklı adları ayırmaya devam eder', () => {
    expect(fold('Üretim')).not.toBe(fold('Uretim Bir'));
  });
});

describe('normRef', () => {
  it('boşlukları atar ve büyütür', () => {
    expect(normRef('ab 12')).toBe('AB12');
  });

  it('Türkçe büyütme kuralını kullanır', () => {
    expect(normRef('izmir')).toBe('İZMİR');
  });
});

describe('basHarfBuyuk', () => {
  it('ilk harf Türkçe kuralla büyür, kalanı korunur, boşluklar toparlanır', () => {
    expect(basHarfBuyuk('  işe   alım ')).toBe('İşe alım');
    expect(basHarfBuyuk('ılgı')).toBe('Ilgı');
    expect(basHarfBuyuk('iK memnuniyeti')).toBe('İK memnuniyeti');
  });
  it('etiket anahtarı: Türkçe karakter ve harf büyüklüğü farkı yok', () => {
    const anahtar = new Set(['bagımlılık', 'bağımlılık', 'Bağımlılık', 'Bağimlilik', 'BAĞIMLILIK'].map(fold));
    expect([...anahtar]).toEqual(['bagimlilik']);
  });
});
