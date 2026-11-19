// Kapsam hesabı testleri. Veritabanı gerekmez; kural saf fonksiyonda.
import { describe, expect, it } from 'vitest';
import { buildScope, isEmptyScope, scopeCovers, type ScopeRow } from './scope.js';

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
