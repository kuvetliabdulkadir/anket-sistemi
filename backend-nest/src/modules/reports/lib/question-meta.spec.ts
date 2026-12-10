import { describe, expect, it } from 'vitest';
import { etiketler, noktaSayisi, soruBirlestir, type SoruSatiri } from './question-meta.js';

const tabanSoru = (ek: Partial<SoruSatiri> = {}): SoruSatiri => ({
  id: 'q1',
  lineage: '11111111-1111-1111-1111-111111111111',
  versionId: '1',
  type: 'scale5',
  text: 'Eski metin',
  section: null,
  dimension: 'Genel',
  sort: 1,
  reverse: false,
  settings: {},
  options: [],
  rows: [],
  conditional: false,
  ...ek,
});

describe('question-meta', () => {
  it('noktaSayisi: semantic_diff 7 dışında hep 5 döner', () => {
    expect(noktaSayisi('scale5', { points: 7 })).toBe(5);
    expect(noktaSayisi('semantic_diff', { points: 7 })).toBe(7);
    expect(noktaSayisi('semantic_diff', { points: 3 })).toBe(5);
  });

  it('etiketler: tam valueLabels varsa onu, yoksa uçlarda sol/sağ ve arada sayıları döner', () => {
    expect(etiketler({ valueLabels: ['A', 'B', 'C', 'D', 'E'] }, 5)).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect(etiketler({ valueLabels: ['Eksik'], scaleLabels: { left: 'Kötü', right: 'İyi' } }, 5)).toEqual([
      'Kötü',
      '2',
      '3',
      '4',
      'İyi',
    ]);
  });

  it('soruBirlestir: aynı lineage için en yeni sürümü alır, versionIds ve conditional birleştirir, sıralar', () => {
    const sonuc = soruBirlestir([
      tabanSoru({ versionId: '1', text: 'Sürüm 1', conditional: true, sort: 2 }),
      tabanSoru({
        versionId: '2',
        text: 'Sürüm 2',
        conditional: false,
        sort: 1,
        settings: { unit: 'TL', fields: [{ id: 'f1', label: 'Ad' }, { id: 5 }] },
      }),
      tabanSoru({
        id: 'q2',
        lineage: '22222222-2222-2222-2222-222222222222',
        versionId: '1',
        text: 'İkinci soru',
        sort: 2,
      }),
    ]);

    expect(sonuc).toHaveLength(2);
    expect(sonuc[0]).toMatchObject({
      text: 'Sürüm 2',
      conditional: true,
      versionIds: ['1', '2'],
      unit: 'TL',
      fields: [{ id: 'f1', label: 'Ad' }],
    });
    expect(sonuc[1]!.id).toBe('q2');
  });
});
