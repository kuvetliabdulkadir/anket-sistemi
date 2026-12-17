import { isVisible, logicAnswers } from './logic';
import { describe, expect, it } from 'vitest';
import type { Question } from '@anket/api';
import { getTypeDef, validateQuestion } from './registry';
import { dateBounds } from './inputs/DateField';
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

  it('date: hareketli sınır (past = en geç bugün, future = en erken bugün)', () => {
    const bugun = '2026-12-17';
    expect(dateBounds({ dateLimit: 'past' }, bugun)).toEqual({ min: '1900-01-01', max: bugun });
    expect(dateBounds({ dateLimit: 'future' }, bugun)).toEqual({ min: bugun, max: '2100-12-31' });
    // Sabit sınır daha darsa o geçerli kalır
    expect(dateBounds({ dateLimit: 'past', maxDate: '2000-01-01' }, bugun).max).toBe('2000-01-01');
    // Gerçek bugünle: yarın doğum tarihi olamaz
    const yarin = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    expect(validateQuestion(q({ type: 'date', dateLimit: 'past' }), yarin, '')).toEqual({ key: 'question.dateRange' });
    expect(validateQuestion(q({ type: 'date', dateLimit: 'future' }), '2000-01-01', '')).toEqual({ key: 'question.dateRange' });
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

it('metin sınırı, alt alanlar, tekrarlı sıralama ve sayı hassasiyetini denetler', () => {
  for (const type of ['short_text','long_text'] as const) {
    expect(validateQuestion(q({type,maxLength:2}), 'abc','')?.key).toBe('question.textTooLong');
  }
  const multi = q({type:'multi_text',required:false,fields:[{id:'a',label:'A',required:true},{id:'b',label:'B',required:false}]});
  expect(validateQuestion(multi,{b:'x'},'')?.key).toBe('question.requiredError');
  expect(validateQuestion(multi,{c:'x'},'')?.key).toBe('question.invalidAnswer');
  expect(validateQuestion(q({type:'ranking'}),['x','x'],'')?.key).toBe('question.invalidAnswer');
  for (const raw of ['10000','1,234']) expect(validateQuestion(q({type:'number',decimals:true}),raw,'')?.key).toBe('question.numberInvalid');
});

it('ondalıklı sayı metni koşullu soruyu açar', () => {
  const target = q({type:'short_text', logic:{match:'all',rules:[{questionId:'n',op:'gt',values:[3]}]}});
  const source = q({id:'n',type:'number',decimals:true});
  expect(isVisible(target,logicAnswers([source],{n:'3,5'}))).toBe(true);
  expect(isVisible(target,logicAnswers([source],{n:'2,5'}))).toBe(false);
});
