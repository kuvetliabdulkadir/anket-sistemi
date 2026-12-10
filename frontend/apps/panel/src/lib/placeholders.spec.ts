import { describe, expect, it } from 'vitest';
import type { PlaceholderList } from '@anket/api';
import { fillPlaceholders, splitError, unknownVars } from './placeholders';

const LISTE: PlaceholderList = {
  base: [
    { key: 'ad', sample: 'Ayşe' },
    { key: 'birim', sample: 'Kadıköy Şube' },
    { key: 'olay_tarihi', sample: '20.12.2026' },
  ],
  eventFields: [{ code: 'f_plaka', label: 'Plaka', sample: '34 ABC 123' }],
};

describe('panel · placeholders (mesaj değişken yardımcıları)', () => {
  it('unknownVars yalnızca tanınmayan tek süslü değişkenleri tekil döner, {{1}} yoksayılır', () => {
    const known = (k: string) => k === 'ad' || k === 'link';
    expect(unknownVars('Merhaba {ad}, {{1}} {bilinmeyen} {diger} {bilinmeyen} {link}', known)).toEqual([
      'bilinmeyen',
      'diger',
    ]);
  });

  it('splitError hata kodunu ve parantezli değişken adını ayırır', () => {
    expect(splitError('required')).toEqual(['required', undefined]);
    expect(splitError('unknownPlaceholder:foo')).toEqual(['unknownPlaceholder', '{foo}']);
    expect(splitError('unknownPlaceholder:{foo}, {bar}')).toEqual(['unknownPlaceholder', '{foo}, {bar}']);
  });

  it('fillPlaceholders temel, olay alanı, eski takma ad ve override değerlerini doldurur', () => {
    const out = fillPlaceholders(
      'Sayın {ad}, {bayi_adi} ({islem_tarihi}) araç {f_plaka} — {tanimsiz}',
      LISTE,
      { ad: 'Mehmet' },
    );
    expect(out).toBe('Sayın Mehmet, Kadıköy Şube (20.12.2026) araç 34 ABC 123 — {tanimsiz}');
  });
});
