// Cevap → tablo satırı birim testleri: her soru tipi ve bozuk girdiler.
import { describe, expect, it } from 'vitest';
import {
  cevapSatirlari,
  sureKovasi,
  type SoruEslemesi,
} from './answer-rows.js';

const soru = (
  id: string,
  type: string,
  opts: string[] = [],
  rows: string[] = [],
): SoruEslemesi => ({
  id,
  type,
  options: new Map(opts.map((o, i) => [o, `${id}o${i}`])),
  rows: new Map(rows.map((r, i) => [r, `${id}r${i}`])),
});

const S = new Map<string, SoruEslemesi>([
  ['tek', soru('1', 'single', ['a', 'b', '__other'])],
  ['cok', soru('2', 'multi', ['a', 'b'])],
  ['olc', soru('3', 'scale5')],
  ['mat', soru('4', 'matrix', [], ['x', 'y'])],
  ['sir', soru('5', 'ranking', ['a', 'b', 'c'])],
  ['tar', soru('6', 'date')],
  ['kis', soru('7', 'short_text')],
  ['mtx', soru('8', 'multi_text')],
  ['lst', soru('9', 'repeat_list')],
  ['evh', soru('10', 'yes_no', ['yes', 'no'])],
]);

describe('cevap satırları', () => {
  it('seçimli sorular: seçenek kimliği; "Diğer" metni yorum olur', () => {
    expect(
      cevapSatirlari({ tek: '__other' }, { tek: ' kendi cevabım ' }, S),
    ).toEqual([{ questionId: '1', optionId: '1o2', text: 'kendi cevabım' }]);
    expect(cevapSatirlari({ cok: ['a', 'b', 'a'], evh: 'no' }, {}, S)).toEqual([
      { questionId: '2', optionId: '2o0' },
      { questionId: '2', optionId: '2o1' },
      { questionId: '10', optionId: '10o1' },
    ]);
  });

  it('sayısal, matris, sıralama, tarih', () => {
    expect(
      cevapSatirlari(
        {
          olc: 4,
          mat: { x: 2, y: 5, z: 1 },
          sir: ['c', 'a'],
          tar: '2026-12-01',
        },
        {},
        S,
      ),
    ).toEqual([
      { questionId: '3', valueNum: 4 },
      { questionId: '4', rowId: '4r0', valueNum: 2 },
      { questionId: '4', rowId: '4r1', valueNum: 5 },
      { questionId: '5', optionId: '5o2', valueNum: 1 },
      { questionId: '5', optionId: '5o0', valueNum: 2 },
      { questionId: '6', valueDate: '2026-12-01' },
    ]);
  });

  it('metinler: kısa metin, çoklu metin (alan kimliğiyle), liste maddeleri; boşlar atlanır', () => {
    expect(
      cevapSatirlari(
        {
          kis: '  Merhaba ',
          mtx: { ad: 'A', soyad: ' ' },
          lst: ['bir', '', 'iki'],
        },
        {},
        S,
      ),
    ).toEqual([
      { questionId: '7', text: 'Merhaba' },
      { questionId: '8', text: 'A', field: 'ad' },
      { questionId: '9', text: 'bir' },
      { questionId: '9', text: 'iki' },
    ]);
  });

  it('liste 3 madde → 3 satır, çoklu metin 2 alan → 2 satır', () => {
    const l = cevapSatirlari({ lst: ['bir', 'iki', 'üç'] }, {}, S);
    expect(l).toHaveLength(3);
    expect(l.every((r) => r.questionId === '9')).toBe(true);
    const m = cevapSatirlari({ mtx: { ad: 'A', soyad: 'B' } }, {}, S);
    expect(m).toEqual([
      { questionId: '8', text: 'A', field: 'ad' },
      { questionId: '8', text: 'B', field: 'soyad' },
    ]);
  });

  it('bozuk / tanınmayan girdiler sessizce atlanır', () => {
    expect(
      cevapSatirlari(
        {
          yok: 1,
          tek: 'olmayan',
          olc: 'beş',
          mat: [1],
          tar: '01.12.2026',
          cok: 'a',
          sir: [1, 2],
        },
        {},
        S,
      ),
    ).toEqual([]);
    expect(cevapSatirlari({ olc: 1e9 }, {}, S)).toEqual([]); // numeric(6,2) taşmaz
  });

  it('metin 5000 karakterde kesilir', () => {
    expect(
      cevapSatirlari({ kis: 'a'.repeat(6000) }, {}, S)[0]!.text,
    ).toHaveLength(5000);
  });
});

it('süre kovası', () => {
  const t = new Date('2026-12-01T10:00:00Z');
  expect(sureKovasi(null, t)).toBeNull();
  expect(sureKovasi(new Date('2026-12-01T09:59:00Z'), t)).toBe('<2');
  expect(sureKovasi(new Date('2026-12-01T09:53:00Z'), t)).toBe('5-10');
});
