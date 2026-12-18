import { describe, expect, it } from 'vitest';
import { soruBirlestir, type SoruSatiri } from './question-meta.js';
import {
  cevapGruplari,
  satirlar,
  type DokumParcasi,
  type Kisi,
} from './respondent-lines.js';

const meta = (u: Partial<SoruSatiri>) =>
  soruBirlestir([
    {
      id: 'q',
      lineage: 'L',
      versionId: '1',
      type: 'single',
      text: 'Soru',
      section: null,
      dimension: null,
      sort: 1,
      reverse: false,
      settings: {},
      options: [
        { value: 'a', label: 'Elma', isOther: false },
        { value: 'b', label: 'Armut', isOther: false },
        { value: '__other', label: 'Diğer', isOther: true },
      ],
      rows: [
        { key: 'r1', label: 'Ücret' },
        { key: 'r2', label: 'Yan hak' },
      ],
      conditional: false,
      ...u,
    },
  ])[0]!;
const p = (u: Partial<DokumParcasi>): DokumParcasi => ({
  lineage: 'L',
  responseId: 'x',
  option: null,
  row: null,
  num: null,
  date: null,
  text: null,
  field: null,
  ...u,
});

describe('satirlar', () => {
  it('seçim: seçenek sırasıyla; "Diğer" metniyle', () => {
    const q = meta({ type: 'multi' });
    expect(
      satirlar(q, [p({ option: '__other', text: 'Ayva' }), p({ option: 'a' })]),
    ).toEqual(['Elma', 'Diğer: Ayva']);
    expect(satirlar(q, [])).toBeNull();
  });

  it('sıralama, matris, ölçek etiketi, sayı birimi, tarih', () => {
    expect(
      satirlar(meta({ type: 'ranking' }), [
        p({ option: 'b', num: 2 }),
        p({ option: 'a', num: 1 }),
      ]),
    ).toEqual(['1. Elma', '2. Armut']);
    expect(
      satirlar(meta({ type: 'matrix' }), [
        p({ row: 'r2', num: 3 }),
        p({ row: 'r1', num: 4 }),
      ]),
    ).toEqual(['Ücret: 4', 'Yan hak: 3']);
    const olcek = meta({
      type: 'scale5',
      settings: { valueLabels: ['Çok kötü', 'Kötü', 'Orta', 'İyi', 'Çok iyi'] },
    });
    expect(satirlar(olcek, [p({ num: 4 })])).toEqual(['4 — İyi']);
    expect(satirlar(meta({ type: 'nps' }), [p({ num: 9 })])).toEqual(['9']);
    expect(
      satirlar(meta({ type: 'number', settings: { unit: 'yıl' } }), [
        p({ num: 12 }),
      ]),
    ).toEqual(['12 yıl']);
    expect(
      satirlar(meta({ type: 'date' }), [p({ date: '2026-11-03' })]),
    ).toEqual(['3 Kasım 2026']);
  });

  it('metinler: çoklu metinde alan adı, liste maddeleri', () => {
    const q = meta({
      type: 'multi_text',
      settings: {
        fields: [
          { id: 'f1', label: 'Öneri' },
          { id: 'f2', label: 'Şikâyet' },
        ],
      },
    });
    expect(
      satirlar(q, [
        p({ field: 'f2', text: 'geç' }),
        p({ field: 'f1', text: 'erken' }),
      ]),
    ).toEqual(['Öneri: erken', 'Şikâyet: geç']);
    expect(
      satirlar(meta({ type: 'repeat_list' }), [
        p({ text: 'bir' }),
        p({ text: 'iki' }),
      ]),
    ).toEqual(['bir', 'iki']);
  });
});

describe('cevapGruplari', () => {
  const kisiler: Kisi[] = [
    { id: 'r1', name: 'Zeynep', unit: 'A' },
    { id: 'r2', name: 'Çağrı', unit: 'A' },
    { id: 'r3', name: 'Ali', unit: 'B' },
  ];

  it('seçim: seçenek sırasıyla, boş grup yok, kişiler Türkçe ada göre', () => {
    const ps = new Map([
      ['r1', [p({ option: 'a' })]],
      ['r2', [p({ option: 'a' })]],
      ['r3', [p({ option: '__other', text: 'x' })]],
    ]);
    expect(cevapGruplari(meta({}), kisiler, ps)).toEqual([
      { label: 'Elma', people: [kisiler[1], kisiler[0]] }, // Çağrı, Zeynep
      { label: 'Diğer', people: [kisiler[2]] },
    ]);
  });

  it('sıralama: yalnız 1. sıra; ölçek: değere göre sıralı', () => {
    const sira = new Map([
      ['r1', [p({ option: 'b', num: 1 }), p({ option: 'a', num: 2 })]],
      ['r3', [p({ option: 'a', num: 1 })]],
    ]);
    expect(
      cevapGruplari(meta({ type: 'ranking' }), kisiler, sira).map((g) => [
        g.label,
        g.people.length,
      ]),
    ).toEqual([
      ['1. sırada: Elma', 1],
      ['1. sırada: Armut', 1],
    ]);
    const olcek = new Map([
      ['r1', [p({ num: 5 })]],
      ['r2', [p({ num: 10 })]],
      ['r3', [p({ num: 5 })]],
    ]);
    expect(
      cevapGruplari(meta({ type: 'nps' }), kisiler, olcek).map((g) => [
        g.label,
        g.people.map((x) => x.name),
      ]),
    ).toEqual([
      ['5', ['Ali', 'Zeynep']],
      ['10', ['Çağrı']],
    ]);
  });

  it('matris: satır × değer', () => {
    const ps = new Map([
      ['r1', [p({ row: 'r1', num: 4 })]],
      ['r2', [p({ row: 'r1', num: 2 })]],
    ]);
    expect(
      cevapGruplari(meta({ type: 'matrix' }), kisiler, ps).map((g) => g.label),
    ).toEqual(['Ücret: 2', 'Ücret: 4']);
  });
});

it('fotoğraf yanıtını adet olarak gösterir', () => {
  expect(satirlar(meta({type:'photo'}),[p({num:2})])).toEqual(['2 fotoğraf']);
});

it('belge de kabul eden soruda adet "dosya" olarak yazılır', () => {
  expect(satirlar(meta({type:'photo', settings:{accept:['photo','document']}}),[p({num:3})])).toEqual(['3 dosya']);
});
