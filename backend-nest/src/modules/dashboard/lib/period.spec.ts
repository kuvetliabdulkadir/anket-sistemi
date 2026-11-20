import { describe, expect, it } from 'vitest';
import {
  donem,
  egilim,
  kovaBasi,
  kovalar,
  oncekiDonem,
  toplam,
} from './period.js';

// 2026-11-20 Cuma 12:00 İstanbul
const SIMDI = Date.parse('2026-11-20T12:00:00+03:00');
const iso = (s: string) => new Date(Date.parse(s)).toISOString();

describe('dönem', () => {
  it('30 gün, çeyrek, yıl İstanbul takvimiyle', () => {
    expect(donem('30d', undefined, undefined, SIMDI)).toEqual([
      SIMDI - 30 * 86_400_000,
      SIMDI,
    ]);
    expect(
      new Date(donem('quarter', undefined, undefined, SIMDI)[0]).toISOString(),
    ).toBe(iso('2026-10-01T00:00:00+03:00'));
    expect(
      new Date(donem('year', undefined, undefined, SIMDI)[0]).toISOString(),
    ).toBe(iso('2026-01-01T00:00:00+03:00'));
  });

  it('özel: bitiş günü dahil, en çok şimdi; geçersizse 30 gün', () => {
    const [a, b] = donem('custom', '2026-11-01', '2026-11-30', SIMDI);
    expect(new Date(a).toISOString()).toBe(iso('2026-11-01T00:00:00+03:00'));
    expect(b).toBe(SIMDI);
    expect(donem('custom', '2026-11-10', '2026-11-01', SIMDI)[0]).toBe(
      SIMDI - 30 * 86_400_000,
    );
    expect(oncekiDonem([100, 300])).toEqual([-100, 100]);
  });
});

describe('kovalar', () => {
  it('hafta pazartesi, ay 1i; İstanbul gece yarısı', () => {
    // Pazar 23:30 İstanbul → o haftanın pazartesisi
    expect(
      new Date(
        kovaBasi(Date.parse('2026-11-22T23:30:00+03:00'), 'week'),
      ).toISOString(),
    ).toBe(iso('2026-11-16T00:00:00+03:00'));
    // Pazartesi 00:30 İstanbul (UTC'de hâlâ pazar) → yeni hafta
    expect(
      new Date(
        kovaBasi(Date.parse('2026-11-23T00:30:00+03:00'), 'week'),
      ).toISOString(),
    ).toBe(iso('2026-11-23T00:00:00+03:00'));
    expect(new Date(kovaBasi(SIMDI, 'month')).toISOString()).toBe(
      iso('2026-11-01T00:00:00+03:00'),
    );
  });

  it('dönemdeki tüm kovalar, yıl sonunu aşan ay', () => {
    const ay = kovalar(
      [
        Date.parse('2026-11-10T00:00:00+03:00'),
        Date.parse('2027-01-05T00:00:00+03:00'),
      ],
      'month',
    );
    expect(ay.map((t) => new Date(t).toISOString())).toEqual([
      iso('2026-11-01T00:00:00+03:00'),
      iso('2026-12-01T00:00:00+03:00'),
      iso('2027-01-01T00:00:00+03:00'),
    ]);
    expect(kovalar([SIMDI - 14 * 86_400_000, SIMDI], 'week')).toHaveLength(3);
  });
});

describe('eğilim ve toplam (kohort)', () => {
  const satirlar = [
    { opensAt: new Date('2026-11-17T09:00:00+03:00'), sent: 10, completed: 4 },
    { opensAt: new Date('2026-11-18T09:00:00+03:00'), sent: 10, completed: 6 },
    { opensAt: new Date('2026-10-01T09:00:00+03:00'), sent: 5, completed: 5 },
  ];

  it('gönderim açıldığı haftaya yazılır; boş hafta oran null', () => {
    const e = egilim(
      satirlar,
      [Date.parse('2026-11-09T00:00:00+03:00'), SIMDI],
      'week',
    );
    expect(e.map((p) => [p.sent, p.completed, p.rate])).toEqual([
      [0, 0, null],
      [20, 10, 50],
    ]);
  });

  it('toplam yalnız dönem içi; davet yoksa oran 0', () => {
    expect(
      toplam(satirlar, [Date.parse('2026-11-01T00:00:00+03:00'), SIMDI]),
    ).toEqual({ sent: 20, rate: 50 });
    expect(toplam([], [0, 1])).toEqual({ sent: 0, rate: 0 });
  });
});
