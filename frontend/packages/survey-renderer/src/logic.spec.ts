import { describe, expect, it } from 'vitest';
import type { Question } from '@anket/api';
import { isVisible } from './logic';

const soru = (logic?: Question['logic']): Question => ({
  id: 'q2',
  type: 'short_text',
  text: 'Açıklama',
  required: false,
  logic,
});

describe('survey-renderer · isVisible (koşullu dallanma)', () => {
  it('kuralı olmayan soru her zaman görünür', () => {
    expect(isVisible(soru(), {})).toBe(true);
    expect(isVisible(soru({ match: 'all', rules: [] }), {})).toBe(true);
  });

  it('answered: boş/null gizli, dolu metin veya dizi görünür', () => {
    const q = soru({ match: 'all', rules: [{ questionId: 'q1', op: 'answered' }] });
    expect(isVisible(q, {})).toBe(false);
    expect(isVisible(q, { q1: '' })).toBe(false);
    expect(isVisible(q, { q1: [] })).toBe(false);
    expect(isVisible(q, { q1: 'evet' })).toBe(true);
    expect(isVisible(q, { q1: ['a'] })).toBe(true);
    expect(isVisible(q, { q1: 0 })).toBe(true);
  });

  it('in ve not_in: tekli ve çoklu cevaplarda doğru çalışır', () => {
    const qIn = soru({ match: 'all', rules: [{ questionId: 'q1', op: 'in', values: ['evet', 'belki'] }] });
    expect(isVisible(qIn, { q1: 'evet' })).toBe(true);
    expect(isVisible(qIn, { q1: ['hayir', 'belki'] })).toBe(true);
    expect(isVisible(qIn, { q1: 'hayir' })).toBe(false);

    const qNot = soru({ match: 'all', rules: [{ questionId: 'q1', op: 'not_in', values: ['hayir'] }] });
    expect(isVisible(qNot, { q1: 'evet' })).toBe(true);
    expect(isVisible(qNot, { q1: 'hayir' })).toBe(false);
    expect(isVisible(qNot, {})).toBe(true);
  });

  it('gt ve lt: yalnızca sayısal cevaplarda karşılaştırır', () => {
    const qGt = soru({ match: 'all', rules: [{ questionId: 'q1', op: 'gt', values: [3] }] });
    expect(isVisible(qGt, { q1: 4 })).toBe(true);
    expect(isVisible(qGt, { q1: 3 })).toBe(false);
    expect(isVisible(qGt, { q1: '5' })).toBe(false);

    const qLt = soru({ match: 'all', rules: [{ questionId: 'q1', op: 'lt', values: [3] }] });
    expect(isVisible(qLt, { q1: 2 })).toBe(true);
    expect(isVisible(qLt, { q1: 3 })).toBe(false);
  });

  it('match: all tüm kuralları, any en az bir kuralı ister', () => {
    const rules = [
      { questionId: 'q1', op: 'in' as const, values: ['evet'] },
      { questionId: 'q3', op: 'gt' as const, values: [7] },
    ];
    expect(isVisible(soru({ match: 'all', rules }), { q1: 'evet', q3: 5 })).toBe(false);
    expect(isVisible(soru({ match: 'all', rules }), { q1: 'evet', q3: 9 })).toBe(true);
    expect(isVisible(soru({ match: 'any', rules }), { q1: 'evet', q3: 5 })).toBe(true);
    expect(isVisible(soru({ match: 'any', rules }), { q1: 'hayir', q3: 5 })).toBe(false);
  });
});
