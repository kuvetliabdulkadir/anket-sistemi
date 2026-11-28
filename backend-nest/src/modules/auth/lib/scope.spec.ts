// Kapsam hesabı testleri. Veritabanı gerekmez; kural saf fonksiyonda.
import { describe, expect, it } from 'vitest';
import { buildScope, isEmptyScope, scopeCovers, scopeCoversPerson, typesAllow, type ScopeRow } from './scope.js';

const satir = (unitPath: string | null, includeDescendants = true): ScopeRow => ({
  unitPath,
  includeDescendants,
  surveyScope: null,
});

describe('kapsam hesabı', () => {
  it('süper admin sınırsızdır', () => {
    expect(buildScope([], true).unlimited).toBe(true);
  });

  it('hiç atama yoksa kapsam boştur (sınırsız DEĞİL)', () => {
    const s = buildScope([]);
    expect(s.unlimited).toBe(false);
    expect(isEmptyScope(s)).toBe(true);
  });

  it('birimsiz atama kurum geneli yetkidir', () => {
    expect(buildScope([satir(null)]).unlimited).toBe(true);
  });

  it('alt birimler dahil atama alt ağacı kapsar', () => {
    const s = buildScope([satir('merkez.uretim')]);
    expect(scopeCovers(s, 'merkez.uretim')).toBe(true);
    expect(scopeCovers(s, 'merkez.uretim.kalite')).toBe(true);
    expect(scopeCovers(s, 'merkez.satis')).toBe(false);
  });

  it('alt birimler hariç atama yalnız o birimi kapsar', () => {
    const s = buildScope([satir('merkez.uretim', false)]);
    expect(scopeCovers(s, 'merkez.uretim')).toBe(true);
    expect(scopeCovers(s, 'merkez.uretim.kalite')).toBe(false);
  });

  it('iki rolün kapsamı toplanır', () => {
    const s = buildScope([satir('merkez.uretim'), satir('bolge.ege')]);
    expect(scopeCovers(s, 'merkez.uretim.kalite')).toBe(true);
    expect(scopeCovers(s, 'bolge.ege.izmir')).toBe(true);
    expect(scopeCovers(s, 'merkez.satis')).toBe(false);
  });

  // Fazlalık temizliği: 'merkez' alt ağacıyla varsa 'merkez.uretim'i ayrıca tutmak gereksiz.
  it('üst yol varken alt yol listeden düşer', () => {
    const s = buildScope([satir('merkez'), satir('merkez.uretim')]);
    expect(s.subtreePaths).toEqual(['merkez']);
  });

  it('alt ağaçla kapsanan tam-eşitlik yolu listeden düşer', () => {
    const s = buildScope([satir('merkez'), satir('merkez.uretim', false)]);
    expect(s.exactPaths).toEqual([]);
    expect(scopeCovers(s, 'merkez.uretim')).toBe(true);
  });

  // 'merkez.uretim' ile 'merkez.uretimhane' karışmamalı: ayırıcı nokta.
  it('benzer adlı kardeş birim kapsama girmez', () => {
    const s = buildScope([satir('merkez.uretim')]);
    expect(scopeCovers(s, 'merkez.uretimhane')).toBe(false);
  });

  it('bir atama sınırsızsa diğerlerinin sınırı önemsizdir', () => {
    const s = buildScope([satir('merkez.uretim', false), satir(null)]);
    expect(s.unlimited).toBe(true);
    expect(scopeCovers(s, 'her.hangi.yol')).toBe(true);
  });
});

describe('kişi türü boyutu (28 Kasım)', () => {
  const satir = (o: Partial<ScopeRow>): ScopeRow => ({
    unitPath: 'k.a',
    includeDescendants: true,
    surveyScope: null,
    personTypes: null,
    ...o,
  });

  it('türler birleşir; türsüz tek atama sınırı kaldırır', () => {
    expect(buildScope([satir({ personTypes: ['customer'] }), satir({ unitPath: 'k.b', personTypes: ['dealer'] })]).types).toEqual([
      'customer',
      'dealer',
    ]);
    expect(buildScope([satir({ personTypes: ['customer'] }), satir({ unitPath: 'k.b' })]).types).toBeNull();
  });

  it('kurum geneli + tür sınırı: unlimited değil, allUnits doğru', () => {
    const s = buildScope([satir({ unitPath: null, personTypes: ['dealer'] })]);
    expect(s).toMatchObject({ unlimited: false, allUnits: true, types: ['dealer'] });
    expect(isEmptyScope(s)).toBe(false);
    expect(scopeCovers(s, 'x.y')).toBe(true);
  });

  it('kişi: rollerinden biri yeter; yazmada her değişen rol izinli olmalı', () => {
    const s = buildScope([satir({ personTypes: ['dealer'] })]);
    expect(scopeCoversPerson(s, 'k.a.1', ['dealer', 'employee'])).toBe(true);
    expect(scopeCoversPerson(s, 'k.a.1', ['employee'])).toBe(false);
    expect(scopeCoversPerson(s, 'k.b', ['dealer'])).toBe(false);
    expect(typesAllow(s, ['dealer'])).toBe(true);
    expect(typesAllow(s, ['dealer', 'employee'])).toBe(false);
  });
});
