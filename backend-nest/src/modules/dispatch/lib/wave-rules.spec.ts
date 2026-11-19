// Gönderim kuralları birim testleri.
import { describe, expect, it } from 'vitest';
import {
  etkinEsik,
  hatirlatmaDenetle,
  metinDenetle,
  soruSayisi,
  zamanDenetle,
} from './wave-rules.js';

const SIMDI = new Date('2026-12-01T09:00:00Z');

describe('zaman', () => {
  it('hemen başlarsa başlangıç şimdi', () => {
    expect(
      zamanDenetle({ startAt: null, endAt: '2026-12-10T09:00:00Z' }, SIMDI),
    ).toEqual({
      opens: SIMDI,
      closes: new Date('2026-12-10T09:00:00Z'),
    });
  });
  it('geçmiş başlangıç ve başlangıçtan önceki bitiş reddedilir', () => {
    expect(
      zamanDenetle(
        { startAt: '2026-11-30T09:00:00Z', endAt: '2026-12-10T09:00:00Z' },
        SIMDI,
      ),
    ).toEqual({
      hata: { startAt: 'past' },
    });
    expect(
      zamanDenetle({ startAt: null, endAt: '2026-12-01T08:00:00Z' }, SIMDI),
    ).toEqual({
      hata: { endAt: 'after_start' },
    });
    expect(zamanDenetle({ startAt: null, endAt: 'bozuk' }, SIMDI)).toEqual({
      hata: { endAt: 'after_start' },
    });
  });
});

describe('hatırlatma', () => {
  it('1–14 gün, 1–3 adet', () => {
    expect(hatirlatmaDenetle(null)).toBeNull();
    expect(hatirlatmaDenetle({ everyDays: 3, maxCount: 3 })).toBeNull();
    expect(hatirlatmaDenetle({ everyDays: 3, maxCount: 5 })).toBe(
      'reminderRange',
    );
    expect(hatirlatmaDenetle({ everyDays: 0, maxCount: 1 })).toBe(
      'reminderRange',
    );
    expect(hatirlatmaDenetle({ everyDays: 1.5, maxCount: 1 })).toBe(
      'reminderRange',
    );
  });
});

describe('metin', () => {
  it('{link} zorunlu', () => {
    expect(metinDenetle('Merhaba {link}')).toBeNull();
    expect(metinDenetle('Merhaba')).toBe('linkRequired');
    expect(metinDenetle('  ')).toBe('required');
    expect(metinDenetle(`${'a'.repeat(1000)}{link}`)).toBe('tooLong');
  });
});

describe('eşik', () => {
  it('en büyüğü geçer, 5 altına inmez', () => {
    expect(etkinEsik(3, null)).toBe(5);
    expect(etkinEsik(8, 6)).toBe(8);
    expect(etkinEsik(5, 12)).toBe(12);
    expect(etkinEsik('x', null)).toBe(5);
  });
});

it('soru sayısı', () => {
  expect(
    soruSayisi({ sections: [{ questions: [1, 2] }, { questions: [3] }, {}] }),
  ).toBe(3);
  expect(soruSayisi(null)).toBe(0);
});
