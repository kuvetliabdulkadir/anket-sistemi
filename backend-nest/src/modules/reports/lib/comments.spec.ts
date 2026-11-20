import { describe, expect, it } from 'vitest';
import {
  alanAdi,
  ara,
  enYeni,
  karistir,
  maskeliMi,
  opakKimlik,
  yorumGruplari,
  type MetinSorusu,
  type YorumSatiri,
} from './comments.js';

const anahtar = Buffer.alloc(32, 3);
const soru = (u: Partial<MetinSorusu>): MetinSorusu => ({
  id: 'q',
  lineage: 'L',
  text: 'Soru',
  type: 'long_text',
  fields: [],
  ...u,
});
let no = 0;
const yorum = (u: Partial<YorumSatiri>): YorumSatiri => ({
  id: String(++no),
  lineage: 'L',
  responseId: `r${no}`,
  text: 'metin',
  entities: null,
  day: '2026-11-18',
  at: null,
  releaseNo: 1,
  ...u,
});

describe('yorum kuralları', () => {
  it('opak kimlik: sabit, ankete bağlı, ardışık değil', () => {
    const a = opakKimlik(anahtar, '7', '100');
    expect(opakKimlik(anahtar, '7', '100')).toBe(a);
    expect(opakKimlik(anahtar, '8', '100')).not.toBe(a);
    expect(a).toMatch(/^[\w-]{22}$/);
    expect(a).not.toContain('100');
  });

  it('maskeli bayrağı ve çoklu metin alan adı', () => {
    expect(maskeliMi({ name: 1, phone: 0 })).toBe(true);
    expect(maskeliMi({ name: 0, field: 'f1' })).toBe(false);
    expect(maskeliMi(null)).toBe(false);
    const q = soru({ fields: [{ id: 'f1', label: 'Öneri' }] });
    expect(alanAdi(q, { field: 'f1' })).toBe('Öneri');
    expect(alanAdi(q, { field: 'yok' })).toBeNull();
  });

  it('gruplar: uzun metin önce, kısa sonda; eşik altı ve boş soru yok', () => {
    const sorular = [
      soru({ id: 'kisa', lineage: 'K', type: 'short_text' }),
      soru({ id: 'uzun', lineage: 'U' }),
      soru({ id: 'az', lineage: 'A' }),
      soru({ id: 'bos', lineage: 'B' }),
    ];
    const ys = [
      ...Array.from({ length: 5 }, () => yorum({ lineage: 'K' })),
      ...Array.from({ length: 5 }, () => yorum({ lineage: 'U' })),
      // aynı kişiden 5 yorum: cevaplayan 1 → eşik altı
      ...Array.from({ length: 5 }, () =>
        yorum({ lineage: 'A', responseId: 'tek' }),
      ),
    ];
    expect(yorumGruplari(sorular, ys, 5).map((g) => g.q.id)).toEqual([
      'uzun',
      'kisa',
    ]);
    expect(yorumGruplari(sorular, ys, 0).map((g) => g.q.id)).toEqual([
      'uzun',
      'az',
      'kisa',
    ]);
  });

  it('karışık sıra tohumla sabit, tohum değişince değişir', () => {
    const xs = Array.from({ length: 30 }, (_, i) => ({ opak: `k${i}` }));
    const a = karistir(xs, 1).map((x) => x.opak);
    expect(karistir(xs, 1).map((x) => x.opak)).toEqual(a);
    expect(karistir(xs, 2).map((x) => x.opak)).not.toEqual(a);
    expect([...a].sort()).toEqual(xs.map((x) => x.opak).sort());
  });

  it('en yeni önce; Türkçe arama', () => {
    const xs = [
      { day: '2026-11-01', at: '2026-11-01T09:00:00Z', t: 'İyi' },
      { day: '2026-11-02', at: null, t: 'ışık' },
    ];
    expect(enYeni(xs).map((x) => x.t)).toEqual(['ışık', 'İyi']);
    expect(ara(xs, 'iyi', (x) => x.t).map((x) => x.t)).toEqual(['İyi']);
    expect(ara(xs, 'IŞ', (x) => x.t).map((x) => x.t)).toEqual(['ışık']);
    expect(ara(xs, '  ', (x) => x.t)).toHaveLength(2);
  });
});
