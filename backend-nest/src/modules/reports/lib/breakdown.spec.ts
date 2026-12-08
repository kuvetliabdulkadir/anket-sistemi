import { describe, expect, it } from 'vitest';
import {
  birimGruplari,
  inilebilir,
  olcuDegeri,
  olculer,
  olcuSorulari,
  satirlar,
  yolBul,
  type Birim,
  type Grup,
} from './breakdown.js';
import { soruBirlestir, type SoruSatiri } from './question-meta.js';

const soru = (u: Partial<SoruSatiri>): SoruSatiri => ({
  id: 'q1',
  lineage: 'L1',
  versionId: '1',
  type: 'scale5',
  text: 'Soru',
  section: null,
  dimension: null,
  sort: 1,
  reverse: false,
  settings: {},
  options: [],
  rows: [],
  conditional: false,
  ...u,
});
const sorular = soruBirlestir([
  soru({ id: 'a', lineage: 'La', dimension: 'Ücret', sort: 1 }),
  soru({ id: 'b', lineage: 'Lb', sort: 2, reverse: true }),
  soru({ id: 'n', lineage: 'Ln', type: 'nps', text: 'Tavsiye', sort: 3 }),
  soru({ id: 't', lineage: 'Lt', type: 'long_text', sort: 4 }),
]);
const kume = (...xs: string[]) => new Set(xs);
const grup = (id: string, n: number): Grup => ({
  id,
  label: id,
  cevaplar: new Set(Array.from({ length: n }, (_, i) => `${id}${i}`)),
  hasChildren: true,
});

describe('ölçütler', () => {
  it('genel, NPS, etiket, tek soru sırasıyla', () => {
    expect(olculer(sorular).map((o) => `${o.id}/${o.kind}`)).toEqual([
      'overall/avg',
      'q:n/nps',
      'tag:Ücret/avg',
      'q:a/avg',
      'q:b/avg',
    ]);
    expect(olcuSorulari(sorular, 'tag:Ücret').map((q) => q.id)).toEqual(['a']);
    expect(olcuSorulari(sorular, 'overall').map((q) => q.id)).toEqual([
      'a',
      'b',
    ]);
  });

  it('değer: ölçekte ters puan çevrilir, NPS skor; yalnız kümedeki cevaplar', () => {
    const puan = [
      { lineage: 'La', responseId: 'r1', num: 5 },
      { lineage: 'Lb', responseId: 'r1', num: 5 }, // ters → 1
      { lineage: 'La', responseId: 'r2', num: 1 },
      { lineage: 'Ln', responseId: 'r1', num: 10 },
      { lineage: 'Ln', responseId: 'r2', num: 3 },
    ];
    expect(olcuDegeri(olcuSorulari(sorular, 'overall'), puan, kume('r1'))).toBe(
      3,
    );
    expect(
      olcuDegeri(olcuSorulari(sorular, 'q:n'), puan, kume('r1', 'r2')),
    ).toBe(0);
    expect(
      olcuDegeri(olcuSorulari(sorular, 'q:a'), puan, kume('x')),
    ).toBeNull();
  });
});

describe('satırlar ve gizleme', () => {
  it('tek gizli grup → en küçük görünen tamamlayıcı gizlenir', () => {
    const r = satirlar(
      [grup('A', 8), grup('B', 6), grup('C', 3), grup('D', 0)],
      () => 4,
      5,
    );
    expect(r.map((x) => [x.id, x.n, x.hidden])).toEqual([
      ['A', 8, null],
      ['B', null, 'complement'],
      ['C', null, 'insufficient'],
    ]);
    expect(r.find((x) => x.id === 'B')!.hasChildren).toBe(false);
  });

  it('iki küçük grup toplamı eşik altı → bir tane daha gizlenir; toplamı yeterliyse durur', () => {
    const r = satirlar(
      [grup('A', 9), grup('B', 7), grup('C', 2), grup('D', 2)],
      () => 4,
      5,
    );
    expect(
      r
        .filter((x) => x.hidden)
        .map((x) => x.id)
        .sort(),
    ).toEqual(['B', 'C', 'D']);
    const s = satirlar([grup('A', 9), grup('C', 3), grup('D', 3)], () => 4, 5);
    expect(s.filter((x) => x.hidden).map((x) => x.id)).toEqual(['C', 'D']);
  });

  it('ölçüye eşik altı kişi cevap verdiyse grup eşiği geçse de satır gizlenir (O4)', () => {
    // A: 8 cevap, 8'i ölçüye cevap verdi · B: 6 cevap, yalnız 1'i (isteğe bağlı soru)
    const olcu: Record<string, number> = { A: 8, B: 1, C: 6 };
    const r = satirlar(
      [grup('A', 8), grup('B', 6), grup('C', 6)],
      () => 4,
      5,
      (g) => olcu[g.id]!,
    );
    expect(r.find((x) => x.id === 'B')).toMatchObject({
      n: null,
      value: null,
      hidden: 'insufficient',
    });
    // Gizlinin ölçü toplamı (1) eşik altı → en az cevaplı görünen de gizlenir (fark ele vermesin)
    expect(r.find((x) => x.id === 'C')).toMatchObject({
      value: null,
      hidden: 'complement',
    });
    expect(r.find((x) => x.id === 'A')).toMatchObject({
      n: 8,
      value: 4,
      hidden: null,
    });
  });

  it('ölçüye hiç cevap verilmeyen grup gizlenmez (değer zaten boş), tamamlayıcı gerektirmez', () => {
    const olcu: Record<string, number> = { A: 8, B: 0 };
    const r = satirlar(
      [grup('A', 8), grup('B', 6)],
      (g) => (g.id === 'B' ? null : 4),
      5,
      (g) => olcu[g.id]!,
    );
    expect(r.every((x) => x.hidden === null)).toBe(true);
  });

  it('eşik 0: hiçbir şey gizlenmez; görünenler değere göre', () => {
    const r = satirlar(
      [grup('A', 1), grup('B', 2)],
      (g) => (g.id === 'A' ? 2 : 4),
      0,
    );
    expect(r.map((x) => [x.id, x.n, x.value])).toEqual([
      ['B', 2, 4],
      ['A', 1, 2],
    ]);
  });
});

describe('birim ağacı', () => {
  const birimler: Birim[] = [
    { id: '1', name: 'Kök', path: 'k', parentId: null },
    { id: '2', name: 'A', path: 'k.a', parentId: '1' },
    { id: '3', name: 'A1', path: 'k.a.x', parentId: '2' },
    { id: '4', name: 'B', path: 'k.b', parentId: '1' },
    { id: '5', name: 'AB', path: 'k.ab', parentId: '1' },
  ];
  const cevap = (responseId: string, path: string) => ({ responseId, path });

  it('alt ağaç gruplanır, öneki benzeyen kardeş karışmaz, doğrudan bağlılar ayrı grup', () => {
    const g = birimGruplari(birimler, birimler[0]!, [
      cevap('r1', 'k.a'),
      cevap('r2', 'k.a.x'),
      cevap('r3', 'k.ab'),
      cevap('r4', 'k'),
    ]);
    expect(g.map((x) => [x.id, [...x.cevaplar], x.hasChildren])).toEqual([
      ['2', ['r1', 'r2'], true],
      ['4', [], false],
      ['5', ['r3'], false],
      ['1', ['r4'], false],
    ]);
  });

  it('kök düzeyinde doğrudan grup yok; yol kökten düğüme', () => {
    expect(birimGruplari(birimler, null, []).map((x) => x.id)).toEqual(['1']);
    expect(yolBul(birimler, '3').map((x) => x.label)).toEqual([
      'Kök',
      'A',
      'A1',
    ]);
  });

  it('gizli satırın içine adresle inilemez; görünen satıra inilir', () => {
    // Kökte: A 6 cevap (görünür), B 6 (tamamlayıcı gizli), AB 1 (eşik altı); eşik 5
    const cs = [
      ...Array.from({ length: 6 }, (_, i) => cevap(`a${i}`, 'k.a.x')),
      ...Array.from({ length: 6 }, (_, i) => cevap(`b${i}`, 'k.b')),
      cevap('ab', 'k.ab'),
    ];
    const kok = birimler[0]!;
    const byId = (id: string) => birimler.find((b) => b.id === id)!;
    // Eşit boyda ilk sıradaki (A) tamamlayıcı gizlenir: B görünür kalır
    const gizli = satirlar(birimGruplari(birimler, kok, cs), () => null, 5)
      .filter((r) => r.hidden)
      .map((r) => r.id)
      .sort();
    expect(gizli).toEqual(['2', '5']);
    expect(inilebilir(birimler, kok, byId('2'), cs, 5)).toBe(false);
    // Gizli A'nın altındaki A1'e de inilemez
    expect(inilebilir(birimler, kok, byId('3'), cs, 5)).toBe(false);
    expect(inilebilir(birimler, kok, byId('4'), cs, 5)).toBe(true);
    // Eşik 0 (isimlide kişi dökümü izni): gizleme yok
    expect(inilebilir(birimler, kok, byId('3'), cs, 0)).toBe(true);
  });
});
