import { expect, it } from 'vitest';
import { validateQuestion } from './registry';

it('fotoğraf zorunluluğunu ve soru limitini uygular', () => {
  const q = { id: 'pic', type: 'photo', text: 'Fotoğraf', required: true, maxItems: 1 } as const;
  expect(validateQuestion(q, [], '')?.key).toBe('question.requiredError');
  expect(validateQuestion(q, ['a'], '')).toBeNull();
  expect(validateQuestion(q, ['a','b'], '')?.key).toBe('question.listMaxError');
  expect(validateQuestion({...q, required:false}, null, '')).toBeNull();
});
