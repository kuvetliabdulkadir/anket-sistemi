import { expect, it } from 'vitest';
import { validateQuestion } from './registry';
import { fileLimits } from './fileLimits';

it('fotoğraf zorunluluğunu ve soru limitini uygular', () => {
  const q = { id: 'pic', type: 'photo', text: 'Fotoğraf', required: true, maxItems: 1 } as const;
  expect(validateQuestion(q, [], '')?.key).toBe('question.requiredError');
  expect(validateQuestion(q, ['a'], '')).toBeNull();
  expect(validateQuestion(q, ['a','b'], '')?.key).toBe('question.listMaxError');
  expect(validateQuestion({...q, required:false}, null, '')).toBeNull();
});

it('fotoğraf ve belge sınırı ayrı; seçilmeyen türün sınırı 0', () => {
  expect(fileLimits({})).toEqual({ photo: 3, document: 0 });
  expect(fileLimits({ accept: ['document'], maxItems: 9, maxDocs: 2 })).toEqual({ photo: 0, document: 2 });
  const q = { id: 'pic', type: 'photo', text: 'Dosya', required: true, accept: ['photo', 'document'], maxItems: 1, maxDocs: 2 } as const;
  expect(validateQuestion(q, ['a', 'b', 'c'], '')).toBeNull();
  expect(validateQuestion(q, ['a', 'b', 'c', 'd'], '')?.key).toBe('question.listMaxError');
});
