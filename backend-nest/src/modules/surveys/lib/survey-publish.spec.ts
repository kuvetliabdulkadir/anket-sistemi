// survey-publish.ts testleri: belge → tablo satırları, JSONLogic, özet.
import { describe, expect, it } from 'vitest';
import { belgeOzeti, DIGER_DEGERI, kanonikJson, yayinPlani } from './survey-publish.js';

const belge = [
  {
    id: 's1',
    title: 'Genel',
    questions: [
      {
        id: 'qa',
        type: 'single',
        text: 'Bölümünüz?',
        required: true,
        options: [
          { id: 'o1', label: 'Satış' },
          { id: 'o2', label: 'Üretim' },
        ],
        allowOther: true,
        shuffle: true,
      },
      { id: 'qb', type: 'scale5', text: 'Memnuniyet', reportTag: ' Bağlılık ', reverse: true, description: 'Açıklama' },
    ],
  },
  {
    id: 's2',
    title: 'Ek',
    questions: [
      {
        id: 'qc',
        type: 'matrix',
        text: 'Değerlendirin',
        rows: [{ id: 'r1', label: 'Ücret' }],
        logic: {
          match: 'any',
          rules: [
            { questionId: 'qa', op: 'in', values: ['o1'] },
            { questionId: 'qb', op: 'lt', values: [3] },
            { questionId: 'qa', op: 'not_in', values: ['o2'] },
            { questionId: 'qb', op: 'answered' },
          ],
        },
      },
    ],
  },
];

describe('yayinPlani', () => {
  const plan = yayinPlani(belge);

  it('bölümler ve sorular sırayla; key Q1, Q2 …', () => {
    expect(plan.bolumler).toEqual([
      { title: 'Genel', sort: 1 },
      { title: 'Ek', sort: 2 },
    ]);
    expect(plan.sorular.map((q) => [q.key, q.clientId, q.bolum, q.sort])).toEqual([
      ['Q1', 'qa', 0, 1],
      ['Q2', 'qb', 0, 2],
      ['Q3', 'qc', 1, 3],
    ]);
  });

  it('seçenek kimliği rapor kodu olur; "Diğer" ayrı satır', () => {
    expect(plan.sorular[0]!.secenekler).toEqual([
      { value: 'o1', label: 'Satış', sort: 1, isOther: false },
      { value: 'o2', label: 'Üretim', sort: 2, isOther: false },
      { value: DIGER_DEGERI, label: 'Diğer', sort: 3, isOther: true },
    ]);
  });

  it('açılan alanlar kolonlara, kalanı settings\'e (editör kimliği dahil)', () => {
    const [qa, qb] = plan.sorular;
    expect(qa!.settings).toEqual({ id: 'qa', shuffle: true });
    expect(qa!.required).toBe(true);
    expect(qb).toMatchObject({ dimension: 'Bağlılık', reverse: true, helpText: 'Açıklama', required: false });
  });

  it('seçeneksiz Evet/Hayır sorusuna yes/no seçenek satırı eklenir', () => {
    const p = yayinPlani([{ title: 'B', questions: [{ id: 'qy', type: 'yes_no', text: 'Önerir misiniz?', required: true }] }]);
    expect(p.sorular[0]!.secenekler.map((o) => o.value)).toEqual(['yes', 'no']);
    const bos = yayinPlani([{ title: 'B', questions: [{ id: 'qy', type: 'yes_no', text: 'S', options: [] }] }]);
    expect(bos.sorular[0]!.secenekler.map((o) => o.value)).toEqual(['yes', 'no']);
  });

  it('iki özel etiketli Evet/Hayır sorusunun seçenekleri korunur', () => {
    const options = [{ id: 'k', label: 'Kesinlikle' }, { id: 'a', label: 'Asla' }];
    const p = yayinPlani([{ title: 'B', questions: [{ id: 'qy', type: 'yes_no', text: 'S', options }] }]);
    expect(p.sorular[0]!.secenekler.map((o) => [o.value, o.label])).toEqual([['k', 'Kesinlikle'], ['a', 'Asla']]);
  });

  it('matris satırları', () => {
    expect(plan.sorular[2]!.satirlar).toEqual([{ rowKey: 'r1', label: 'Ücret', sort: 1 }]);
  });

  it('mantık JSONLogic\'e çevrilir; değişken bakılan sorunun key\'i', () => {
    expect(plan.sorular[2]!.kosul).toEqual({
      or: [
        { in: [{ var: 'Q1' }, ['o1']] },
        { '<': [{ var: 'Q2' }, 3] },
        { '!': { in: [{ var: 'Q1' }, ['o2']] } },
        { '!!': { var: 'Q2' } },
      ],
    });
    expect(plan.sorular[0]!.kosul).toBeNull();
  });
});

describe('özet', () => {
  it('anahtar sırası özeti değiştirmez (jsonb sırayı kendi düzenine çevirir)', () => {
    expect(kanonikJson({ b: 1, a: [{ d: 2, c: 3 }] })).toBe('{"a":[{"c":3,"d":2}],"b":1}');
    expect(belgeOzeti({ b: 1, a: 2 }).equals(belgeOzeti({ a: 2, b: 1 }))).toBe(true);
  });

  it('içerik değişirse özet değişir', () => {
    expect(belgeOzeti({ a: 1 }).equals(belgeOzeti({ a: 2 }))).toBe(false);
    expect(belgeOzeti({ a: 1 })).toHaveLength(32);
  });
});
