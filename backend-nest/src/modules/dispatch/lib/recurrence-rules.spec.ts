// Tekrarlayan gönderim takvimi birim testleri (6.6).
import { describe, expect, it } from 'vitest';
import {
  donemAni,
  donemGunu,
  ilerleyenDonem,
  sonrakiDonem,
  takvimHatasi,
  type Takvim,
} from './recurrence-rules.js';

const aylik: Takvim = {
  cadence: 'monthly',
  everyWeeks: null,
  startOn: '2027-01-31',
  sendTime: '09:30',
};
const sinirsiz = { endsOn: null, maxRuns: null };

describe('dönem günü', () => {
  it('ay sonu taşması birikmez: 31 Ocak → 28 Şubat → 31 Mart', () => {
    expect([0, 1, 2, 3].map((n) => donemGunu(aylik, n))).toEqual([
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
      '2027-04-30',
    ]);
  });

  it('artık yıl, üç ayda bir, yılda bir, yıl devri', () => {
    expect(donemGunu({ ...aylik, startOn: '2028-01-31' }, 1)).toBe(
      '2028-02-29',
    );
    expect(
      donemGunu({ ...aylik, cadence: 'quarterly', startOn: '2026-11-15' }, 1),
    ).toBe('2027-02-15');
    expect(
      donemGunu({ ...aylik, cadence: 'yearly', startOn: '2028-02-29' }, 1),
    ).toBe('2029-02-28');
    expect(
      donemGunu({ ...aylik, cadence: 'semiannual', startOn: '2026-08-10' }, 3),
    ).toBe('2028-02-10');
  });

  it('her N haftada bir', () => {
    expect(
      donemGunu(
        {
          cadence: 'weeks',
          everyWeeks: 2,
          startOn: '2026-12-28',
          sendTime: '10:00',
        },
        1,
      ),
    ).toBe('2027-01-11');
  });

  it('saat İstanbul saati (UTC+3)', () => {
    expect(donemAni(aylik, 0).toISOString()).toBe('2027-01-31T06:30:00.000Z');
  });
});

describe('sıradaki dönem ve bitiş', () => {
  it('N dönem: N. dönemden sonra biter', () => {
    expect(sonrakiDonem(aylik, 2, { endsOn: null, maxRuns: 3 })?.n).toBe(2);
    expect(sonrakiDonem(aylik, 3, { endsOn: null, maxRuns: 3 })).toBeNull();
  });

  it('bitiş günü dahil', () => {
    expect(
      sonrakiDonem(aylik, 2, { endsOn: '2027-03-31', maxRuns: null })?.n,
    ).toBe(2);
    expect(
      sonrakiDonem(aylik, 2, { endsOn: '2027-03-30', maxRuns: null }),
    ).toBeNull();
  });

  it('sürdürmede kaçan dönemler atlanır: şimdiden sonraki ilk dönem', () => {
    const s = ilerleyenDonem(
      aylik,
      0,
      sinirsiz,
      new Date('2027-04-10T00:00:00Z'),
    );
    expect(s?.n).toBe(3);
    expect(donemGunu(aylik, s!.n)).toBe('2027-04-30');
    expect(
      ilerleyenDonem(
        aylik,
        0,
        { endsOn: '2027-03-31', maxRuns: null },
        new Date('2027-04-10T00:00:00Z'),
      ),
    ).toBeNull();
  });
});

describe('tanım doğrulaması', () => {
  const temel = {
    cadence: 'monthly',
    everyWeeks: null,
    openDays: 14,
    endsOn: null,
    maxRuns: null,
    startOn: '2027-01-01',
  };
  it('geçerli tanım', () => {
    expect(takvimHatasi(temel)).toEqual({});
  });
  it('açık kalma süresi sıklıktan kısa olmalı', () => {
    expect(takvimHatasi({ ...temel, openDays: 28 })).toEqual({
      endAt: 'overlap',
    });
    expect(
      takvimHatasi({ ...temel, cadence: 'weeks', everyWeeks: 2, openDays: 13 }),
    ).toEqual({});
    expect(
      takvimHatasi({ ...temel, cadence: 'weeks', everyWeeks: 2, openDays: 14 }),
    ).toEqual({ endAt: 'overlap' });
  });
  it('alan hataları', () => {
    expect(takvimHatasi({ ...temel, cadence: 'daily' })).toEqual({
      cadence: 'required',
    });
    expect(
      takvimHatasi({ ...temel, cadence: 'weeks', everyWeeks: 30 }),
    ).toEqual({ everyWeeks: 'range' });
    expect(takvimHatasi({ ...temel, maxRuns: 1 })).toEqual({
      maxRuns: 'range',
    });
    expect(takvimHatasi({ ...temel, endsOn: '2026-12-31' })).toEqual({
      endsOn: 'after_start',
    });
  });
});
