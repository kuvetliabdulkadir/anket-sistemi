// Soru bazında toplu sonuçlar (sahte sunucu). Yalnız toplam sayılar çıkar; kişi bazında cevap hiç dönmez (K17).
// Sayı sorusunda en uçtaki "eşik" kadar değer gösterilmez (tek kişinin uç değeri tanınmasın);
// cevaplayanı eşik altında kalan sorunun sonucu hiç verilmez.
import type { ChoiceCount, QuestionData, QuestionResult } from '../../reports';
import type { AnswerValue, Question, Section } from '../../types';
import type { StoredResponse } from '../data/responses';

const r1 = (v: number) => Math.round(v * 10) / 10;
const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const sd = (xs: number[]) => {
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
};

export const SCALE_TYPES = ['scale5', 'star', 'semantic_diff', 'matrix'];

/** Ölçek cevabını 1–5'e çevirir; ters puanlı soruda çevirir (yüksek = olumlu) */
export function scoresOf(q: Question, v: AnswerValue | undefined): number[] {
  if (v === null || v === undefined) return [];
  const points = q.type === 'semantic_diff' ? q.points ?? 5 : 5;
  const norm = (x: number) => {
    const s = 1 + ((x - 1) * 4) / (points - 1);
    return q.reverse ? 6 - s : s;
  };
  if (q.type === 'matrix' && typeof v === 'object' && !Array.isArray(v)) return Object.values(v).map((x) => norm(Number(x)));
  if (SCALE_TYPES.includes(q.type) && typeof v === 'number') return [norm(v)];
  return [];
}

export function npsOf(values: number[]) {
  const n = values.length;
  const p = values.filter((v) => v >= 9).length;
  const d = values.filter((v) => v <= 6).length;
  return { score: pct(p, n) - pct(d, n), promoters: pct(p, n), detractors: pct(d, n), passives: n ? 100 - pct(p, n) - pct(d, n) : 0 };
}

const labelsOf = (q: Question, points = 5) =>
  q.valueLabels?.length === points
    ? q.valueLabels
    : Array.from({ length: points }, (_, i) => (i === 0 && q.scaleLabels ? q.scaleLabels.left : i === points - 1 && q.scaleLabels ? q.scaleLabels.right : String(i + 1)));

function choice(q: Question, vals: AnswerValue[], others: number): QuestionData {
  const multi = q.type === 'multi';
  const opts = [...(q.options ?? []), ...(others ? [{ id: 'other', label: 'Diğer' }] : [])];
  const options: ChoiceCount[] = opts.map((o) => {
    const count = vals.filter((v) => (Array.isArray(v) ? v.includes(o.id) : v === o.id)).length;
    return { id: o.id, label: o.label, count, pct: pct(count, vals.length) };
  });
  return { kind: 'choice', multi, options, otherCount: others };
}

function numeric(q: Question, xs: number[], threshold: number): QuestionData {
  const s = [...xs].sort((a, b) => a - b);
  const k = Math.min(threshold, Math.floor((s.length - 1) / 2));
  const lo = s[k];
  const hi = s[s.length - 1 - k];
  const width = Math.max(1, Math.ceil((hi - lo + 1) / 6));
  const n = Math.ceil((hi - lo + 1) / width);
  // İlk ve son aralık açık uçludur ("≤ 20", "≥ 57"): uç değerler ayrı görünmez ama toplam cevap sayısını tutar
  const r2 = (value: number) => Math.round(value * 100) / 100;
  const step = s.some((x) => !Number.isInteger(x)) ? 0.01 : 1;
  const bins = Array.from({ length: n }, (_, i) => {
    const from = r2(lo + i * width);
    const to = r2(from + width - step);
    const count = s.filter((x) => (i === 0 || x >= from) && (i === n - 1 || x <= to)).length;
    return { from, to, count };
  });
  return { kind: 'number', unit: q.unit ?? '', bins, avg: r1(mean(s)), median: s[Math.floor(s.length / 2)], low: lo, high: hi };
}

function dataOf(q: Question, vals: AnswerValue[], rs: StoredResponse[], threshold: number): QuestionData {
  switch (q.type) {
    case 'single':
    case 'dropdown':
    case 'yes_no':
    case 'multi':
      return choice(q, vals, rs.filter((r) => r.other[q.id]).length);
    case 'scale5':
    case 'star':
    case 'semantic_diff': {
      const points = q.type === 'semantic_diff' ? q.points ?? 5 : 5;
      const xs = vals as number[];
      return { kind: 'scale', labels: labelsOf(q, points), counts: Array.from({ length: points }, (_, i) => xs.filter((x) => x === i + 1).length), avg: r1(mean(xs)), sd: r1(sd(xs)), reverse: !!q.reverse };
    }
    case 'nps': {
      const xs = vals as number[];
      return { kind: 'nps', ...npsOf(xs), dist: Array.from({ length: 11 }, (_, i) => xs.filter((x) => x === i).length) };
    }
    case 'matrix': {
      const rows = (q.rows ?? []).map((row) => {
        const xs = vals.map((v) => Number((v as Record<string, number>)[row.id])).filter((x) => x > 0);
        return { id: row.id, label: row.label, counts: [1, 2, 3, 4, 5].map((p) => xs.filter((x) => x === p).length), avg: r1(mean(xs)) };
      });
      return { kind: 'matrix', labels: labelsOf(q), rows };
    }
    case 'ranking': {
      const lists = vals as string[][];
      const items = (q.options ?? []).map((o) => {
        const ranks = lists.map((l) => l.indexOf(o.id) + 1).filter((x) => x > 0);
        return { id: o.id, label: o.label, avgRank: r1(mean(ranks)), firstPct: pct(lists.filter((l) => l[0] === o.id).length, lists.length) };
      });
      return { kind: 'ranking', items: items.sort((a, b) => a.avgRank - b.avgRank) };
    }
    case 'number':
      return numeric(q, vals as number[], threshold);
    case 'date': {
      const months = new Map<string, number>();
      (vals as string[]).forEach((d) => months.set(d.slice(0, 7), (months.get(d.slice(0, 7)) ?? 0) + 1));
      return { kind: 'date', buckets: [...months.entries()].sort().map(([m, count]) => ({ month: `${m}-01`, count })) };
    }
    default:
      return { kind: 'text', count: vals.length };
  }
}

const filled = (v: AnswerValue | undefined) =>
  v !== null && v !== undefined && !(typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 0);

export function questionResults(sections: Section[], rs: StoredResponse[], threshold: number): QuestionResult[] {
  let no = 0;
  return sections.flatMap((sec) =>
    sec.questions.map((q) => {
      no += 1;
      const shown = rs.filter((r) => q.id in r.answers);
      const vals = shown.map((r) => r.answers[q.id]).filter(filled) as AnswerValue[];
      const insufficient = vals.length > 0 && vals.length < threshold;
      return {
        id: q.id, no, text: q.text, type: q.type, section: sec.title,
        answered: vals.length, skipped: shown.length - vals.length, conditional: !!q.logic, insufficient,
        data: vals.length && !insufficient ? dataOf(q, vals, shown, threshold) : null,
      };
    }),
  );
}
