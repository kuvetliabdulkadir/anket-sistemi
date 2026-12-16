// Anketi ekranlara (sayfalara) böler.
// "Her soru ayrı ekran": her görünür soru bir sayfa. "Her bölüm ayrı ekran": her bölüm bir sayfa.
// Koşullu sorular cevaplara göre gizlenir; gizli soru sayfalara girmez.
import type { Answers, FillSurvey, OtherTexts, Question } from '@anket/api';
import { isVisible, logicAnswers } from '@anket/survey-renderer';

export interface Item {
  q: Question;
  sectionIndex: number;
  sectionTitle: string;
  number?: number; // ekranda görünen soru numarası
}

/** İletişim izni sorusunun sabit kimliği (müşteri anketi, K17-a) */
export const CONSENT_ID = '__consent';

/** Tüm soruları sıralı listeye çevirir; müşteri anketinde sona izin sorusu eklenir */
export function buildItems(survey: FillSurvey, consent: Question | null): Item[] {
  const items: Item[] = [];
  survey.sections.forEach((s, si) => {
    s.questions.forEach((q) => items.push({ q, sectionIndex: si, sectionTitle: s.title }));
  });
  if (consent && survey.sections.length) {
    const last = survey.sections.length - 1;
    items.push({ q: consent, sectionIndex: last, sectionTitle: survey.sections[last].title });
  }
  return items;
}

/** Görünür sorular (numaralar görünür sıraya göre verilir; izin sorusu numarasız) */
export function visibleItems(items: Item[], answers: Answers, showNumbers: boolean): Item[] {
  const values = logicAnswers(items.map((item) => item.q), answers);
  let n = 0;
  return items
    .filter((it) => isVisible(it.q, values))
    .map((it) => ({ ...it, number: showNumbers && it.q.id !== CONSENT_ID ? ++n : undefined }));
}

/** Görünür soruları sayfalara böler */
export function buildPages(visible: Item[], layout: FillSurvey['layout']): Item[][] {
  if (layout === 'question') return visible.map((it) => [it]);
  const bySection = new Map<number, Item[]>();
  visible.forEach((it) => bySection.set(it.sectionIndex, [...(bySection.get(it.sectionIndex) ?? []), it]));
  return [...bySection.values()];
}

/** Gönderimde yalnız görünür soruların cevapları gider (gizlenen sorunun eski cevabı atılır) */
export function pickVisibleAnswers(visible: Item[], answers: Answers, other: OtherTexts) {
  const a: Answers = {};
  const o: OtherTexts = {};
  visible.forEach(({ q }) => {
    if (answers[q.id] != null) a[q.id] = answers[q.id];
    if (other[q.id]) o[q.id] = other[q.id];
  });
  return { answers: a, other: o };
}
