// Aksiyon kuralları birim testleri (6.2).
import { describe, expect, it } from 'vitest';
import {
  bugunIstanbul,
  degisiklikler,
  gecerliGun,
  gecikmisMi,
  gecisHatasi,
} from './action-rules.js';

describe('durum geçişleri', () => {
  it('açık durumlar birbirine ve tamamlandıya geçer', () => {
    expect(gecisHatasi('planned', 'in_progress', 'owner')).toBeNull();
    expect(gecisHatasi('in_progress', 'blocked', 'owner')).toBeNull();
    expect(gecisHatasi('blocked', 'in_progress', 'owner')).toBeNull();
    expect(gecisHatasi('planned', 'done', 'owner')).toBeNull();
  });

  it('tamamlandı yalnız sürüyor’a geri açılır', () => {
    expect(gecisHatasi('done', 'in_progress', 'owner')).toBeNull();
    expect(gecisHatasi('done', 'planned', 'manager')).toBe('invalid');
    expect(gecisHatasi('done', 'blocked', 'manager')).toBe('invalid');
  });

  it('iptal yalnız yönetici; iptal son durum; aynı durum hata', () => {
    expect(gecisHatasi('planned', 'cancelled', 'owner')).toBe('forbidden');
    expect(gecisHatasi('done', 'cancelled', 'manager')).toBeNull();
    expect(gecisHatasi('cancelled', 'in_progress', 'manager')).toBe('final');
    expect(gecisHatasi('blocked', 'blocked', 'manager')).toBe('same');
  });
});

describe('gecikme', () => {
  it('son tarihi geçmiş açık iş gecikmiş; bugün son gün gecikmiş değil', () => {
    expect(gecikmisMi('2026-11-19', 'in_progress', '2026-11-20')).toBe(true);
    expect(gecikmisMi('2026-11-20', 'planned', '2026-11-20')).toBe(false);
    expect(gecikmisMi(null, 'planned', '2026-11-20')).toBe(false);
  });

  it('tamamlanan ve iptal edilen gecikmiş sayılmaz', () => {
    expect(gecikmisMi('2026-01-01', 'done', '2026-11-20')).toBe(false);
    expect(gecikmisMi('2026-01-01', 'cancelled', '2026-11-20')).toBe(false);
  });

  it('bugün İstanbul saatine göre (UTC gece yarısından önce de)', () => {
    // 20 Kasım 22:30 UTC = 21 Kasım 01:30 İstanbul
    expect(bugunIstanbul(new Date('2026-11-20T22:30:00Z'))).toBe('2026-11-21');
  });
});

describe('tarih ve fark', () => {
  it('gerçek takvim günü', () => {
    expect(gecerliGun('2026-02-28')).toBe(true);
    expect(gecerliGun('2026-02-30')).toBe(false);
    expect(gecerliGun('28.02.2026')).toBe(false);
  });

  it('yalnız değişen alanlar', () => {
    expect(
      degisiklikler(
        { title: 'A', dueOn: null, priority: 'low' },
        { title: 'A', dueOn: '2026-12-01', priority: 'low' },
      ),
    ).toEqual({ dueOn: [null, '2026-12-01'] });
    expect(degisiklikler({ title: 'A' }, { title: 'A' })).toBeNull();
  });
});
