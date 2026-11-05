// Rapor özeti hesapları (sahte sunucu): KPI'lar, günlük katılım, boyut puanları ve kırılım ölçüleri.
// Günlük katılımda anonim ankette eşik altı günler birleştirilir ("ilk 3 gün: 6 cevap"), tek cevaplı gün kalmaz.
import type { KpiValue, ReportSummary } from '../../reports';
import type { Question, Section } from '../../types';
import { responsesOf, type StoredResponse } from '../data/responses';
import { npsOf, SCALE_TYPES, scoresOf } from './reportCalc';
import type { Selection } from './reportStore';

const DAY = 86400000;
const r1 = (v: number) => Math.round(v * 10) / 10;
const allQ = (sections: Section[]) => sections.flatMap((s) => s.questions);

/** Ölçü: "overall" | "q:<id>" | "tag:<etiket>" → kullanılacak sorular */
export function measureQuestions(sections: Section[], measure: string): Question[] {
  const qs = allQ(sections);
  if (measure.startsWith('q:')) return qs.filter((q) => q.id === measure.slice(2));
  if (measure.startsWith('tag:')) return qs.filter((q) => q.reportTag === measure.slice(4) && SCALE_TYPES.includes(q.type));
  return qs.filter((q) => SCALE_TYPES.includes(q.type));
}

/** Cevap kümesinin ölçü değeri: ölçekte ortalama (1–5), NPS sorusunda skor */
export function measureValue(qs: Question[], rs: StoredResponse[]): number | null {
  if (qs.length === 1 && qs[0].type === 'nps') {
    const xs = rs.map((r) => r.answers[qs[0].id]).filter((v): v is number => typeof v === 'number');
    return xs.length ? npsOf(xs).score : null;
  }
  const xs = rs.flatMap((r) => qs.flatMap((q) => scoresOf(q, r.answers[q.id])));
  return xs.length ? r1(xs.reduce((a, b) => a + b, 0) / xs.length) : null;
}

function kpiSet(sections: Section[], rs: StoredResponse[]) {
  const scale = measureQuestions(sections, 'overall');
  const npsQ = allQ(sections).find((q) => q.type === 'nps');
  const scores = rs.flatMap((r) => scale.flatMap((q) => scoresOf(q, r.answers[q.id])));
  return {
    average: scores.length ? r1(scores.reduce((a, b) => a + b, 0) / scores.length) : null,
    nps: npsQ ? measureValue([npsQ], rs) : null,
    positive: scores.length ? Math.round((scores.filter((x) => x >= 3.99).length / scores.length) * 100) : null,
  };
}

const kv = (value: number | null, previous: number | null | undefined): KpiValue | null =>
  value === null ? null : { value, previous: previous ?? null };

export function kpis(sel: Selection): ReportSummary['kpis'] {
  const { survey: s } = sel;
  const now = kpiSet(s.sections, sel.responses);
  // Önceki gönderim: yalnız tek gönderim seçiliyken ve ondan önce başlamış gönderim varsa
  const idx = sel.waveId ? sel.all.findIndex((x) => x.id === sel.waveId) : -1;
  const prev = idx > 0 ? kpiSet(s.sections, responsesOf(sel.all[idx - 1], s.sections)) : null;
  return {
    participationRate: sel.invited ? Math.round((sel.completed / sel.invited) * 100) : 0,
    average: kv(now.average, prev?.average),
    nps: kv(now.nps, prev?.nps),
    positive: kv(now.positive, prev?.positive),
  };
}

/** Günlük katılım; anonimde ardışık günler eşiğe ulaşana kadar birleştirilir */
export function daily(sel: Selection): ReportSummary['daily'] {
  if (!sel.responses.length) return [];
  const byDay = new Map<string, number>();
  sel.responses.forEach((r) => byDay.set(r.day.slice(0, 10), (byDay.get(r.day.slice(0, 10)) ?? 0) + 1));
  const first = Date.parse(sel.responses[0].day.slice(0, 10));
  const last = Date.parse(sel.responses[sel.responses.length - 1].day.slice(0, 10));
  const days = Array.from({ length: Math.round((last - first) / DAY) + 1 }, (_, i) => {
    const d = new Date(first + i * DAY).toISOString();
    return { from: d, to: d, count: byDay.get(d.slice(0, 10)) ?? 0 };
  });
  if (!sel.anonymous) return days;
  type Bucket = ReportSummary['daily'][number];
  const out: Bucket[] = [];
  let open = false;
  let cur: Bucket = days[0];
  for (const d of days) {
    cur = open ? { from: cur.from, to: d.to, count: cur.count + d.count } : { ...d };
    open = cur.count < sel.threshold;
    if (!open) out.push(cur);
  }
  // Eşiğe ulaşmayan son parça bir öncekine katılır
  const tail = out[out.length - 1];
  if (open && tail) out[out.length - 1] = { from: tail.from, to: cur.to, count: tail.count + cur.count };
  else if (open) out.push(cur);
  return out;
}

/** Rapor etiketlerine (yoksa bölümlere) göre boyut puanları */
export function dimensions(sel: Selection): Pick<ReportSummary, 'dimensions' | 'dimensionSource'> {
  const sections = sel.survey.sections;
  const tags = [...new Set(allQ(sections).filter((q) => q.reportTag && SCALE_TYPES.includes(q.type)).map((q) => q.reportTag!))];
  const groups = tags.length
    ? tags.map((tag) => ({ label: tag, qs: measureQuestions(sections, `tag:${tag}`) }))
    : sections.map((sec) => ({ label: sec.title, qs: sec.questions.filter((q) => SCALE_TYPES.includes(q.type)) }));
  return {
    dimensionSource: tags.length ? 'tag' : 'section',
    dimensions: groups
      .filter((g) => g.qs.length)
      .map((g) => ({ label: g.label, avg: measureValue(g.qs, sel.responses) ?? 0, questions: g.qs.length }))
      .filter((g) => g.avg > 0),
  };
}

/** Kırılım ölçüleri: genel ortalama, NPS soruları, etiketler, tek tek ölçek soruları */
export function measures(sections: Section[]) {
  const qs = allQ(sections);
  const tags = [...new Set(qs.filter((q) => q.reportTag && SCALE_TYPES.includes(q.type)).map((q) => q.reportTag!))];
  const short = (t: string) => (t.length > 48 ? `${t.slice(0, 46)}…` : t);
  return [
    ...(qs.some((q) => SCALE_TYPES.includes(q.type)) ? [{ id: 'overall', label: 'Genel ortalama', kind: 'avg' as const }] : []),
    ...qs.filter((q) => q.type === 'nps').map((q) => ({ id: `q:${q.id}`, label: `NPS — ${short(q.text)}`, kind: 'nps' as const })),
    ...tags.map((t) => ({ id: `tag:${t}`, label: `Boyut — ${t}`, kind: 'avg' as const })),
    ...qs.filter((q) => SCALE_TYPES.includes(q.type)).map((q) => ({ id: `q:${q.id}`, label: short(q.text), kind: 'avg' as const })),
  ];
}
