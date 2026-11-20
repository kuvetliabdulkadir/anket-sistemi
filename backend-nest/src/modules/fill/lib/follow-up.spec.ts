import { describe, expect, it } from 'vitest';
import { takipAyari, takipKarari } from './follow-up.js';

const sorular = new Map([
  ['nps', { type: 'nps' }],
  ['olcek', { type: 'scale5' }],
  ['yildiz', { type: 'star' }],
  ['metin', { type: 'long_text' }],
]);
const ayar = takipAyari({ enabled: true, npsMax: 6, scaleMax: 2 });

describe('takip kararı (K17-a)', () => {
  it('yalnız "yes" satır açar; "no", boş ya da takip kapalıysa null', () => {
    expect(takipKarari(ayar, { __consent: 'yes', nps: 9 }, sorular)).toEqual({
      low: false,
    });
    expect(takipKarari(ayar, { __consent: 'no', nps: 2 }, sorular)).toBeNull();
    expect(takipKarari(ayar, { nps: 2 }, sorular)).toBeNull();
    expect(takipKarari(null, { __consent: 'yes' }, sorular)).toBeNull();
  });

  it('düşük puan: NPS ≤ npsMax ya da ölçek/yıldız ≤ scaleMax (sınır dahil)', () => {
    expect(takipKarari(ayar, { __consent: 'yes', nps: 6 }, sorular)).toEqual({
      low: true,
    });
    expect(
      takipKarari(ayar, { __consent: 'yes', nps: 7, olcek: 2 }, sorular),
    ).toEqual({ low: true });
    expect(
      takipKarari(ayar, { __consent: 'yes', yildiz: 3, olcek: 4 }, sorular),
    ).toEqual({ low: false });
    // Tanınmayan soru ve metin sayılmaz
    expect(
      takipKarari(ayar, { __consent: 'yes', yok: 0, metin: 'kötü' }, sorular),
    ).toEqual({ low: false });
  });

  it('ayar okuma: kapalı ya da bozuksa null, eksik sınırlar varsayılan', () => {
    expect(takipAyari({ enabled: false, npsMax: 6, scaleMax: 2 })).toBeNull();
    expect(takipAyari(null)).toBeNull();
    expect(takipAyari('evet')).toBeNull();
    expect(takipAyari({ enabled: true })).toEqual({
      enabled: true,
      npsMax: 6,
      scaleMax: 2,
    });
  });
});
