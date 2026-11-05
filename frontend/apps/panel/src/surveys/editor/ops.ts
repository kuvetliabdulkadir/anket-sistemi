// Bölüm ve soru işlemleri: hepsi saf fonksiyon (eski listeyi değiştirmez, yenisini döner).
// Editör durumu bunlarla güncellenir; geri alma ve otomatik kayıt bu sayede basit kalır.
import type { Question, Section } from '@anket/api';
import { cloneQuestion, uid } from './typeMeta';

/** Hedef yer: hangi bölümün kaçıncı sırası */
export interface Target {
  sectionId: string;
  index: number;
}

export function findQuestion(sections: Section[], id: string) {
  for (let si = 0; si < sections.length; si++) {
    const i = sections[si].questions.findIndex((q) => q.id === id);
    if (i >= 0) return { si, i, section: sections[si], question: sections[si].questions[i] };
  }
  return null;
}

/** Tüm sorular sırayla (numara ve "önceki sorular" için) */
export const allQuestions = (sections: Section[]) => sections.flatMap((s) => s.questions);

export function insertQuestion(sections: Section[], q: Question, target: Target): Section[] {
  return sections.map((s) => {
    if (s.id !== target.sectionId) return s;
    const qs = [...s.questions];
    qs.splice(Math.max(0, Math.min(target.index, qs.length)), 0, q);
    return { ...s, questions: qs };
  });
}

export function removeQuestion(sections: Section[], id: string): Section[] {
  return sections.map((s) => ({ ...s, questions: s.questions.filter((q) => q.id !== id) }));
}

export function updateQuestion(sections: Section[], id: string, patch: Partial<Question> | ((q: Question) => Question)): Section[] {
  return sections.map((s) => ({
    ...s,
    questions: s.questions.map((q) => (q.id !== id ? q : typeof patch === 'function' ? patch(q) : { ...q, ...patch })),
  }));
}

/** Soruyu hedef yere taşır (aynı bölüm içinde yukarıdan aşağı taşırken sıra kaymasını düzeltir) */
export function moveQuestion(sections: Section[], id: string, target: Target): Section[] {
  const from = findQuestion(sections, id);
  if (!from) return sections;
  let index = target.index;
  if (from.section.id === target.sectionId && from.i < index) index -= 1;
  if (from.section.id === target.sectionId && from.i === index) return sections;
  return insertQuestion(removeQuestion(sections, id), from.question, { sectionId: target.sectionId, index });
}

/** Bir yukarı/aşağı: bölümün başında/sonundaysa komşu bölüme geçer (Alt+↑/↓) */
export function moveBy(sections: Section[], id: string, delta: -1 | 1): Section[] {
  const f = findQuestion(sections, id);
  if (!f) return sections;
  const nextIndex = f.i + delta;
  if (nextIndex >= 0 && nextIndex < f.section.questions.length) {
    return moveQuestion(sections, id, { sectionId: f.section.id, index: delta === 1 ? nextIndex + 1 : nextIndex });
  }
  const neighbour = sections[f.si + delta];
  if (!neighbour) return sections;
  return moveQuestion(sections, id, { sectionId: neighbour.id, index: delta === 1 ? 0 : neighbour.questions.length });
}

export function duplicateQuestion(sections: Section[], id: string): { sections: Section[]; newId: string } | null {
  const f = findQuestion(sections, id);
  if (!f) return null;
  const copy = cloneQuestion(f.question);
  return { sections: insertQuestion(sections, copy, { sectionId: f.section.id, index: f.i + 1 }), newId: copy.id };
}

/* ---------- Bölümler ---------- */

export function addSection(sections: Section[], title: string): { sections: Section[]; id: string } {
  const s: Section = { id: uid('s'), title, questions: [] };
  return { sections: [...sections, s], id: s.id };
}

export function updateSection(sections: Section[], id: string, title: string): Section[] {
  return sections.map((s) => (s.id === id ? { ...s, title } : s));
}

export function removeSection(sections: Section[], id: string): Section[] {
  return sections.filter((s) => s.id !== id);
}

export function moveSection(sections: Section[], id: string, delta: -1 | 1): Section[] {
  const i = sections.findIndex((s) => s.id === id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= sections.length) return sections;
  const next = [...sections];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

/** Bölüm kopyası: sorular yeni kimlik alır; bölüm içi mantık kuralları yeni kimliklere bağlanır */
export function duplicateSection(sections: Section[], id: string, titleSuffix: string): Section[] {
  const i = sections.findIndex((s) => s.id === id);
  if (i < 0) return sections;
  const src = sections[i];
  const map = new Map<string, string>();
  const questions = src.questions.map((q) => {
    const c = cloneQuestion(q);
    map.set(q.id, c.id);
    return c;
  });
  questions.forEach((q) => {
    if (q.logic) q.logic = { ...q.logic, rules: q.logic.rules.map((r) => ({ ...r, questionId: map.get(r.questionId) ?? r.questionId })) };
  });
  const copy: Section = { id: uid('s'), title: `${src.title} ${titleSuffix}`.trim(), questions };
  const next = [...sections];
  next.splice(i + 1, 0, copy);
  return next;
}

/** Bölüm listesinin kopyası: tüm soru/bölüm kimlikleri yenilenir, mantık kuralları yeni kimliklere bağlanır */
export function cloneSections(src: Section[]): Section[] {
  const map = new Map<string, string>();
  const out = src.map((s) => ({
    id: uid('s'),
    title: s.title,
    questions: s.questions.map((q) => {
      const c = cloneQuestion(q);
      map.set(q.id, c.id);
      return c;
    }),
  }));
  out.forEach((s) => s.questions.forEach((q) => {
    if (q.logic) q.logic = { ...q.logic, rules: q.logic.rules.map((r) => ({ ...r, questionId: map.get(r.questionId) ?? r.questionId })) };
  }));
  return out;
}

/** Birden çok bölümü sona ekler (şablondan ekleme) */
export function appendSections(sections: Section[], extra: Section[]): Section[] {
  // Boş tek bölüm varsa (yeni anket) onun yerine geçer
  const base = sections.length === 1 && sections[0].questions.length === 0 ? [] : sections;
  return [...base, ...extra];
}
