// survey-list.ts testleri: sekme sayıları, sekme süzgeci, sıralama (sahte API ile aynı davranış).
import { describe, expect, it } from 'vitest';
import {
  sekmeSatirlari,
  sekmeSayilari,
  type SurveySummary,
} from './survey-list.js';

const satir = (
  id: string,
  status: SurveySummary['status'],
  ustu: Partial<SurveySummary> = {},
): SurveySummary => ({
  id,
  title: id,
  categoryId: null,
  status,
  version: 1,
  questionCount: 0,
  privacy: 'anonymous',
  participation: null,
  locked: false,
  deadline: null,
  scheduledAt: null,
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-01T00:00:00.000Z',
  ...ustu,
});

const liste = [
  satir('a', 'draft'),
  satir('b', 'scheduled'),
  satir('c', 'finished'),
  satir('d', 'archived'),
];

describe('sekmeSayilari', () => {
  it('her durumu sayar; "all" arşivi saymaz', () => {
    expect(sekmeSayilari(liste)).toEqual({
      all: 3,
      draft: 1,
      scheduled: 1,
      active: 0,
      finished: 1,
      archived: 1,
    });
  });
});

describe('sekmeSatirlari', () => {
  it('"all" arşivsiz; belirli sekme yalnız o durum', () => {
    expect(
      sekmeSatirlari(liste, 'all', 'updated')
        .map((s) => s.id)
        .sort(),
    ).toEqual(['a', 'b', 'c']);
    expect(
      sekmeSatirlari(liste, 'archived', 'updated').map((s) => s.id),
    ).toEqual(['d']);
  });

  it("başlık sırası Türkçe alfabeyle (Ç, C'den sonra)", () => {
    const l = [
      satir('1', 'draft', { title: 'Çalışan' }),
      satir('2', 'draft', { title: 'Cari' }),
      satir('3', 'draft', { title: 'Bayi' }),
    ];
    expect(sekmeSatirlari(l, 'all', 'title').map((s) => s.title)).toEqual([
      'Bayi',
      'Cari',
      'Çalışan',
    ]);
  });

  it('son güne göre: boş son gün sona', () => {
    const l = [
      satir('1', 'draft'),
      satir('2', 'draft', { deadline: '2026-12-10' }),
      satir('3', 'draft', { deadline: '2026-12-01' }),
    ];
    expect(sekmeSatirlari(l, 'all', 'deadline').map((s) => s.id)).toEqual([
      '3',
      '2',
      '1',
    ]);
  });

  it('varsayılan: son değişiklik en üstte', () => {
    const l = [
      satir('eski', 'draft'),
      satir('yeni', 'draft', { updatedAt: '2026-11-18T00:00:00.000Z' }),
    ];
    expect(sekmeSatirlari(l, 'all', 'updated').map((s) => s.id)).toEqual([
      'yeni',
      'eski',
    ]);
  });
});
