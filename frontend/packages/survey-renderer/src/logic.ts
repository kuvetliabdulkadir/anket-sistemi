// Koşullu gösterim: "3. soruya 1 veya 2 denirse göster" kurallarını değerlendirir.
import type { AnswerValue, Answers, LogicRule, Question } from '@anket/api';

function ruleMatches(rule: LogicRule, answer: AnswerValue): boolean {
  const vals = rule.values ?? [];
  const asList = Array.isArray(answer) ? answer : answer == null ? [] : [answer];
  switch (rule.op) {
    case 'answered':
      return asList.length > 0 && asList.some((x) => x !== '');
    case 'in':
      return asList.some((x) => vals.includes(x as string | number));
    case 'not_in':
      return !asList.some((x) => vals.includes(x as string | number));
    case 'gt':
      return typeof answer === 'number' && answer > Number(vals[0]);
    case 'lt':
      return typeof answer === 'number' && answer < Number(vals[0]);
  }
}

/** Sayı alanı yazım sırasında metin tutar. Yalnız sayı sorularını karşılaştırma için dönüştür. */
export function logicAnswers(questions: Question[], answers: Answers): Answers {
  const result = { ...answers };
  for (const q of questions) {
    const raw = answers[q.id];
    if (q.type !== 'number' || typeof raw !== 'string' || !raw.trim()) continue;
    const value = Number(raw.replace(',', '.'));
    if (Number.isFinite(value)) result[q.id] = value;
  }
  return result;
}

/** Soru şu anki cevaplara göre görünür mü */
export function isVisible(q: Question, answers: Answers): boolean {
  if (!q.logic || q.logic.rules.length === 0) return true;
  const results = q.logic.rules.map((r) => ruleMatches(r, answers[r.questionId] ?? null));
  return q.logic.match === 'all' ? results.every(Boolean) : results.some(Boolean);
}
