import { describe, expect, it } from 'vitest';
import {
  etiketler,
  noktaSayisi,
  soruBirlestir,
  type SoruMeta,
  type SoruSatiri,
} from './question-meta.js';
import {
  sayiDagilimi,
  soruSonuclari,
  type CevapParcasi,
} from './question-results.js';

const satir = (u: Partial<SoruSatiri>): SoruSatiri => ({
  id: 'q1',
  lineage: 'L1',
  versionId: '1',
  type: 'single',
  text: 'Soru',
  section: 'Bölüm',
  dimension: null,
  sort: 1,
  reverse: false,
  settings: {},
  options: [],
  rows: [],
  conditional: false,
  ...u,
});
const meta = (u: Partial<SoruSatiri>): SoruMeta =>
  soruBirlestir([satir(u)])[0]!;

let no = 0;
const p = (u: Partial<CevapParcasi>): CevapParcasi => ({
  lineage: 'L1',
  responseId: `r${++no}`,
  option: null,
  row: null,
  num: null,
  date: null,
  ...u,
});
const sayilar = (n: number) => new Map([['1', n]]);

describe('question-meta', () => {
  it('etiketler: değer etiketleri tamsa onlar, değilse uçlar + sayı', () => {
    expect(etiketler({ valueLabels: ['a', 'b', 'c', 'd', 'e'] }, 5)).toEqual([
      'a',
      'b',
      'c',
      'd',
      'e',
    ]);
    expect(
      etiketler(
        { valueLabels: ['a'], scaleLabels: { left: 'Kötü', right: 'İyi' } },
        5,
      ),
    ).toEqual(['Kötü', '2', '3', '4', 'İyi']);
    expect(etiketler({}, 7)).toHaveLength(7);
  });

  it('nokta sayısı: yalnız anlamsal farkta 7 olabilir', () => {
    expect(noktaSayisi('semantic_diff', { points: 7 })).toBe(7);
    expect(noktaSayisi('semantic_diff', { points: 9 })).toBe(5);
    expect(noktaSayisi('scale5', { points: 7 })).toBe(5);
  });

  it('aynı soru iki sürümde: tek kart, metin en yeniden, koşul herhangisinden', () => {
    const [q, ...diger] = soruBirlestir([
      satir({ versionId: '1', text: 'Eski', conditional: true }),
      satir({ versionId: '2', text: 'Yeni', sort: 3 }),
      satir({ id: 'q0', lineage: 'L0', versionId: '2', sort: 1 }),
    ]);
    expect(q!.id).toBe('q0');
    expect(diger[0]).toMatchObject({
      text: 'Yeni',
      conditional: true,
      versionIds: ['1', '2'],
    });
  });
});

describe('soruSonuclari', () => {
  const secenekli = meta({
    options: [
      { value: 'a', label: 'A', isOther: false },
      { value: 'b', label: 'B', isOther: false },
      { value: '__other', label: 'Diğer', isOther: true },
    ],
  });

  it('seçim: yüzde cevaplayana göre; "Diğer" yalnız seçildiyse', () => {
    const [r] = soruSonuclari(
      [secenekli],
      [p({ option: 'a' }), p({ option: 'a' }), p({ option: 'b' })],
      sayilar(4),
      0,
    );
    expect(r).toMatchObject({
      no: 1,
      answered: 3,
      skipped: 1,
      insufficient: false,
    });
    expect(r!.data).toEqual({
      kind: 'choice',
      multi: false,
      options: [
        { id: 'a', label: 'A', count: 2, pct: 67 },
        { id: 'b', label: 'B', count: 1, pct: 33 },
      ],
      otherCount: 0,
    });
    const [d] = soruSonuclari(
      [secenekli],
      [p({ option: '__other' })],
      sayilar(1),
      0,
    );
    expect(d!.data).toMatchObject({
      otherCount: 1,
      options: [{}, {}, { id: 'other', count: 1, pct: 100 }],
    });
  });

  it('çoklu seçim: kişi başı bir kez sayılır', () => {
    const q = meta({ ...secenekli, type: 'multi', options: secenekli.options });
    const [r] = soruSonuclari(
      [q],
      [
        p({ responseId: 'x', option: 'a' }),
        p({ responseId: 'x', option: 'b' }),
      ],
      sayilar(1),
      0,
    );
    expect(r!.answered).toBe(1);
    expect(r!.data).toMatchObject({
      multi: true,
      options: [
        { count: 1, pct: 100 },
        { count: 1, pct: 100 },
      ],
    });
  });

  it('eşik altı: sonuç yok, koşullu soruda atlanan 0', () => {
    const q = meta({ type: 'scale5', conditional: true });
    const [r] = soruSonuclari(
      [q],
      [p({ num: 4 }), p({ num: 5 })],
      sayilar(10),
      5,
    );
    expect(r).toMatchObject({
      answered: 2,
      skipped: 0,
      conditional: true,
      insufficient: true,
      data: null,
    });
  });

  it('cevapsız soru: veri null, yetersiz değil', () => {
    const [r] = soruSonuclari([meta({ type: 'nps' })], [], sayilar(3), 5);
    expect(r).toMatchObject({
      answered: 0,
      skipped: 3,
      insufficient: false,
      data: null,
    });
  });

  it('ölçek ve NPS', () => {
    const [s] = soruSonuclari(
      [meta({ type: 'scale5', reverse: true })],
      [1, 5, 5].map((num) => p({ num })),
      sayilar(3),
      0,
    );
    expect(s!.data).toMatchObject({
      kind: 'scale',
      counts: [1, 0, 0, 0, 2],
      avg: 3.7,
      sd: 1.9,
      reverse: true,
    });
    const [n] = soruSonuclari(
      [meta({ type: 'nps' })],
      [10, 9, 7, 3].map((num) => p({ num })),
      sayilar(4),
      0,
    );
    expect(n!.data).toMatchObject({
      kind: 'nps',
      score: 25,
      promoters: 50,
      detractors: 25,
      passives: 25,
    });
    expect((n!.data as { dist: number[] }).dist[10]).toBe(1);
  });

  it('matris: satır başına dağılım', () => {
    const q = meta({ type: 'matrix', rows: [{ key: 'r1', label: 'Satır 1' }] });
    const [r] = soruSonuclari(
      [q],
      [p({ row: 'r1', num: 4 }), p({ row: 'r1', num: 2 })],
      sayilar(2),
      0,
    );
    expect(r!.data).toMatchObject({
      kind: 'matrix',
      rows: [{ id: 'r1', counts: [0, 1, 0, 1, 0], avg: 3 }],
    });
  });

  it('sıralama: ortalama sıra ve birinci seçilme', () => {
    const q = meta({ type: 'ranking', options: secenekli.options });
    const ps = [
      p({ responseId: 'x', option: 'a', num: 1 }),
      p({ responseId: 'x', option: 'b', num: 2 }),
      p({ responseId: 'y', option: 'b', num: 1 }),
      p({ responseId: 'y', option: 'a', num: 2 }),
      p({ responseId: 'z', option: 'b', num: 1 }),
    ];
    const [r] = soruSonuclari([q], ps, sayilar(3), 0);
    expect(r!.data).toEqual({
      kind: 'ranking',
      items: [
        { id: 'b', label: 'B', avgRank: 1.3, firstPct: 67 },
        { id: 'a', label: 'A', avgRank: 1.5, firstPct: 33 },
      ],
    });
  });

  it('tarih: aylara; metin: cevaplayan sayısı', () => {
    const [d] = soruSonuclari(
      [meta({ type: 'date' })],
      [
        p({ date: '2026-11-03' }),
        p({ date: '2026-10-30' }),
        p({ date: '2026-11-20' }),
      ],
      sayilar(3),
      0,
    );
    expect(d!.data).toEqual({
      kind: 'date',
      buckets: [
        { month: '2026-10-01', count: 1 },
        { month: '2026-11-01', count: 2 },
      ],
    });
    const [t] = soruSonuclari(
      [meta({ type: 'multi_text' })],
      [p({ responseId: 'x' }), p({ responseId: 'x' })],
      sayilar(1),
      0,
    );
    expect(t!.data).toEqual({ kind: 'text', count: 1 });
  });
});

describe('sayiDagilimi', () => {
  it('uçlardan eşik kadar değer ayrı görünmez; toplam korunur', () => {
    const d = sayiDagilimi([1, 20, 21, 22, 23, 24, 25, 26, 27, 99], 2, 'yıl');
    expect(d).toMatchObject({ low: 21, high: 26, unit: 'yıl', median: 24 });
    expect(d.bins[0]!.count).toBe(3); // 1, 20, 21 → "≤ 21"
    expect(d.bins[d.bins.length - 1]!.count).toBe(3); // 26, 27, 99 → "≥ 26"
    expect(d.bins.reduce((n, b) => n + b.count, 0)).toBe(10);
  });

  it('az değerde kırpma en fazla ortaya kadar', () => {
    expect(sayiDagilimi([5, 9], 5, '')).toMatchObject({ low: 5, high: 9 });
    expect(sayiDagilimi([7], 3, '')).toMatchObject({
      low: 7,
      high: 7,
      bins: [{ from: 7, to: 7, count: 1 }],
    });
  });
});

it('ondalıklı değerler dilimler arasında kaybolmaz', () => {
  const xs = [1,1,1,1,1,1,2.5,10,10,10,10,10,10];
  expect(sayiDagilimi(xs,5,'').bins.reduce((n,b) => n+b.count,0)).toBe(xs.length);
});
