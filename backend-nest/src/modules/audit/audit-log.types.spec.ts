// Log süzgeci kategorileri. Süzgeç SQL'i kategorinin HER önekini "action LIKE önek%" ile eşler
// (en uzun önek kuralı yalnız kategoriOf'ta); bu yüzden bir önek başka kategorideki eylemi yakalamamalı.
import { describe, expect, it } from 'vitest';
import { AUDIT_ACTIONS } from '../../audit/audit-actions.js';
import { AUDIT_CATEGORIES } from './lib/audit-log.categories.js';
import { kategoriOf, onekleriOf } from './audit-log.types.js';

describe('log kategorileri', () => {
  it('rapor erişim listesi değişikliği yetki, reddedilen erişim hassas', () => {
    expect(kategoriOf('report.accessChanged')).toBe('permission');
    expect(kategoriOf('report.accessDenied')).toBe('sensitive');
    expect(onekleriOf('permission').some((o) => 'report.accessDenied'.startsWith(o))).toBe(false);
  });

  it('hiçbir eylem başka kategorinin süzgecine düşmez', () => {
    const kacak: string[] = [];
    for (const eylem of AUDIT_ACTIONS) {
      const k = kategoriOf(eylem);
      for (const diger of AUDIT_CATEGORIES) {
        if (diger !== k && onekleriOf(diger).some((o) => eylem.startsWith(o))) kacak.push(`${eylem} → ${diger}`);
      }
    }
    expect(kacak).toEqual([]);
  });
});
