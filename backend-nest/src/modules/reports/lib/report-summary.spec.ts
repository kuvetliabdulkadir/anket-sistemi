import { describe, expect, it } from 'vitest';
import {
  boyutlar,
  gunluk,
  kpiSeti,
  npsOf,
  olcekPuani,
  type SoruBilgisi,
} from './report-summary.js';

const soru = (u: Partial<SoruBilgisi> & { id: string }): SoruBilgisi => ({
  lineage: u.id,
  type: 'scale5',
  reverse: false,
  points: null,
  dimension: null,
  section: 'Bölüm 1',
  sort: Number(u.id),
  ...u,
});
const harita = (...qs: SoruBilgisi[]) => new Map(qs.map((q) => [q.id, q]));

describe('olcekPuani', () => {
  it('5 puanlık olduğu gibi, ters puanlı çevrilir', () => {
    expect(olcekPuani(soru({ id: '1' }), 4)).toBe(4);
    expect(olcekPuani(soru({ id: '1', reverse: true }), 4)).toBe(2);
  });
  it('7 noktalı anlamsal fark 1–5e çevrilir', () => {
    expect(
      olcekPuani(soru({ id: '1', type: 'semantic_diff', points: 7 }), 7),
    ).toBe(5);
    expect(
      olcekPuani(soru({ id: '1', type: 'semantic_diff', points: 7 }), 4),
    ).toBe(3);
  });
  it('ölçek olmayan soru puan vermez', () => {
    expect(olcekPuani(soru({ id: '1', type: 'nps' }), 9)).toBeNull();
  });
});

describe('npsOf', () => {
  it('öneren − kötüleyen', () => {
    expect(npsOf([10, 9, 8, 3])).toEqual({
      score: 25,
      promoters: 50,
      detractors: 25,
      passives: 25,
    });
  });
});

describe('kpiSeti', () => {
  const qs = harita(
    soru({ id: '1' }),
    soru({ id: '2', type: 'nps' }),
    soru({ id: '3', type: 'nps' }),
  );
  it('ortalama, olumlu ve ilk NPS sorusu', () => {
    const k = kpiSeti(qs, [
      { questionId: '1', value: 5 },
      { questionId: '1', value: 2 },
      { questionId: '2', value: 10 },
      { questionId: '2', value: 5 },
      { questionId: '3', value: 0 },
    ]);
    expect(k).toEqual({ average: 3.5, nps: 0, positive: 50 });
  });
  it('ölçek ve NPS yoksa null', () => {
    expect(kpiSeti(harita(soru({ id: '9', type: 'single' })), [])).toEqual({
      average: null,
      nps: null,
      positive: null,
    });
  });
});

describe('gunluk', () => {
  const gunler = [
    { gun: '2026-11-01', n: 2 },
    { gun: '2026-11-02', n: 4 },
    { gun: '2026-11-04', n: 6 },
    { gun: '2026-11-05', n: 1 },
  ];
  it('isimlide boş günler 0 ile dolar', () => {
    expect(gunluk(gunler, false, 5).map((d) => d.count)).toEqual([
      2, 4, 0, 6, 1,
    ]);
  });
  it('anonimde eşik altı günler birleşir; son parça öncekine katılır', () => {
    expect(gunluk(gunler, true, 5)).toEqual([
      {
        from: '2026-11-01T00:00:00.000Z',
        to: '2026-11-02T00:00:00.000Z',
        count: 6,
      },
      {
        from: '2026-11-03T00:00:00.000Z',
        to: '2026-11-05T00:00:00.000Z',
        count: 7,
      },
    ]);
  });
  it('hiç gün yoksa boş', () => {
    expect(gunluk([], true, 5)).toEqual([]);
  });
});

describe('boyutlar', () => {
  it('etiket varsa etikete göre, soru sayısı farklı soru', () => {
    const qs = harita(
      soru({ id: '1', dimension: 'Kariyer' }),
      soru({ id: '2', dimension: 'Ücret' }),
      soru({ id: '3', dimension: 'Kariyer', lineage: '1' }), // aynı sorunun ikinci sürümü
    );
    expect(
      boyutlar(qs, [
        { questionId: '1', value: 4 },
        { questionId: '3', value: 2 },
        { questionId: '2', value: 5 },
      ]),
    ).toEqual({
      dimensionSource: 'tag',
      dimensions: [
        { label: 'Kariyer', avg: 3, questions: 1 },
        { label: 'Ücret', avg: 5, questions: 1 },
      ],
    });
  });
  it('etiket yoksa bölümlere göre; cevapsız grup gösterilmez', () => {
    const qs = harita(
      soru({ id: '1', section: 'A' }),
      soru({ id: '2', section: 'B' }),
    );
    expect(boyutlar(qs, [{ questionId: '1', value: 3 }])).toEqual({
      dimensionSource: 'section',
      dimensions: [{ label: 'A', avg: 3, questions: 1 }],
    });
  });
});
