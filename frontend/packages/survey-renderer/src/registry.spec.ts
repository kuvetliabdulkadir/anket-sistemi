import { describe, expect, it } from 'vitest';
import type { Question } from '@anket/api';
import { getTypeDef, validateQuestion } from './registry';
import { OTHER } from './types';

const q = (patch: Partial<Question> & Pick<Question, 'type'>): Question => ({
  id: 'q1',
  text: 'Soru',
  required: true,
  ...patch,
});

describe('survey-renderer · validateQuestion & registry', () => {
  it('bilinmeyen soru tipinde unknownType döner', () => {
    expect(getTypeDef('bilinmeyen')).toBeUndefined();
    expect(validateQuestion(q({ type: 'bilinmeyen' as Question['type'] }), 'x', '')).toEqual({
      key: 'question.unknownType',
    });
  });

  it('single: zorunluluk, Diğer metin şartı ve autoAdvance', () => {
    const s = q({ type: 'single' });
    expect(validateQuestion(s, null, '')).toEqual({ key: 'question.requiredError' });
    expect(validateQuestion(s, OTHER, '   ')).toEqual({ key: 'question.otherRequired' });
    expect(validateQuestion(s, OTHER, 'Özel cevap')).toBeNull();
    expect(getTypeDef('single')!.autoAdvance(s, 'opt1')).toBe(true);
    expect(getTypeDef('single')!.autoAdvance(s, OTHER)).toBe(false);
  });

  it('multi: minSelect, maxSelect ve Diğer kuralı', () => {
    const m = q({ type: 'multi', minSelect: 2, maxSelect: 3 });
    expect(validateQuestion(m, ['a'], '')).toEqual({ key: 'question.minSelectError', values: { count: 2 } });
    expect(validateQuestion(m, ['a', 'b', 'c', 'd'], '')).toEqual({ key: 'question.maxSelectError', values: { count: 3 } });
    expect(validateQuestion(m, ['a', OTHER], '')).toEqual({ key: 'question.otherRequired' });
    expect(validateQuestion(m, ['a', OTHER], 'Detay')).toBeNull();
  });

  it('number: tam sayı, ondalık (virgül dahil) ve aralık kontrolü', () => {
    const nInt = q({ type: 'number', min: 1, max: 100 });
    expect(validateQuestion(nInt, '12.5', '')).toEqual({ key: 'question.numberInvalid' });
    expect(validateQuestion(nInt, '0', '')).toEqual({ key: 'question.numberRange', values: { min: 1, max: 100 } });
    expect(validateQuestion(nInt, '42', '')).toBeNull();

    const nDec = q({ type: 'number', decimals: true, min: 0, max: 10 });
    expect(validateQuestion(nDec, '3,5', '')).toBeNull();
    expect(validateQuestion(nDec, 'abc', '')).toEqual({ key: 'question.numberInvalid' });
  });

  it('date: varsayılan 1900–2100 ve özel minDate/maxDate sınırları', () => {
    const d = q({ type: 'date', minDate: '2026-01-01', maxDate: '2026-12-31' });
    expect(validateQuestion(d, '2025-12-31', '')).toEqual({ key: 'question.dateRange' });
    expect(validateQuestion(d, '2026-06-15', '')).toBeNull();

    const dDef = q({ type: 'date', required: false });
    expect(validateQuestion(dDef, null, '')).toBeNull();
    expect(validateQuestion(dDef, '1850-01-01', '')).toEqual({ key: 'question.dateRange' });
  });

  it('repeat_list: isteğe bağlı boş kabul edilir, doluysa minItems/maxItems denetlenir', () => {
    const r = q({ type: 'repeat_list', required: false, minItems: 2, maxItems: 3 });
    expect(validateQuestion(r, [], '')).toBeNull();
    expect(validateQuestion(r, ['tek'], '')).toEqual({ key: 'question.listMinError', values: { count: 2 } });
    expect(validateQuestion(r, ['1', '2', '3', '4'], '')).toEqual({ key: 'question.listMaxError', values: { count: 3 } });
    expect(validateQuestion(r, ['1', '2'], '')).toBeNull();
  });

  it('matrix: zorunlu matriste tüm satırlar dolmadan geçmez', () => {
    const mx = q({
      type: 'matrix',
      rows: [
        { id: 'r1', label: 'Hız' },
        { id: 'r2', label: 'Kalite' },
      ],
    });
    expect(validateQuestion(mx, { r1: '5' }, '')).toEqual({ key: 'question.requiredError' });
    expect(validateQuestion(mx, { r1: '5', r2: '4' }, '')).toBeNull();
  });
});
