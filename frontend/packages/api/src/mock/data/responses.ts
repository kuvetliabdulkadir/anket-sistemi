// Rapor tanıtımının hayali cevapları. Her "kaynak" (bir gönderim ya da otomatik kural) için tamamlanan sayısı kadar
// cevap üretilir. Cevapta KİŞİ YOKTUR (davet ile cevap bağsız, tasarım 3.1): yalnız gün, birim, bayi ve kişi türü.
import type { Answers, OtherTexts, PrivacyMode, Section } from '../../types';
import { answerFor } from './answers';
import { units } from './org';
import { createRandom } from './random';

export type RespondentType = 'employee' | 'customer' | 'stakeholder';

/** Raporun okuduğu kaynak: gönderim (dalga) veya otomatik kural */
export interface ReportSource {
  id: string;
  name: string;
  surveyId: string;
  privacy: PrivacyMode;
  invited: number;
  completed: number;
  sent: number;
  delivered: number;
  startAt: string;
  endAt: string | null;
  days: string[]; // tamamlanan her cevabın günü (eskiden yeniye)
  pool: { unitId: string; type: RespondentType }[]; // cevaplayanların seçildiği kitle
}

export interface StoredResponse {
  id: string;
  sourceId: string;
  day: string;
  unitId: string;
  dealerId: string | null;
  personType: RespondentType;
  answers: Answers;
  other: OtherTexts;
}

const hash = (s: string) => {
  let h = 7;
  for (const ch of s) h = (h * 33 + ch.charCodeAt(0)) >>> 0;
  return h;
};

/** Anketin genel havası (0,55–0,8) ve birimin farkı (−0,4…+0,4) */
const moodOf = (surveyId: string) => 0.55 + (hash(surveyId) % 100) / 400;
const leanOf = (unitId: string) => ((hash(unitId) % 80) - 40) / 100;

const isShown = (rules: { questionId: string; op: string; values?: (string | number)[] }[], match: string, a: Answers) => {
  const ok = rules.map((r) => {
    const v = a[r.questionId];
    if (r.op === 'answered') return v !== null && v !== undefined;
    if (r.op === 'in') return (r.values ?? []).includes(v as string);
    if (r.op === 'not_in') return !(r.values ?? []).includes(v as string);
    if (r.op === 'gt') return typeof v === 'number' && v > Number(r.values?.[0]);
    if (r.op === 'lt') return typeof v === 'number' && v < Number(r.values?.[0]);
    return true;
  });
  return match === 'any' ? ok.some(Boolean) : ok.every(Boolean);
};

const cache = new Map<string, StoredResponse[]>();

export function responsesOf(src: ReportSource, sections: Section[]): StoredResponse[] {
  const key = `${src.id}:${src.completed}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const r = createRandom(hash(src.id) + src.completed);
  const mood = moodOf(src.surveyId);
  const questions = sections.flatMap((s) => s.questions);
  const list = src.days.slice(0, src.completed).map((day, i): StoredResponse => {
    const who = src.pool.length ? r.pick(src.pool) : { unitId: 'u2', type: 'employee' as const };
    const unit = units.find((u) => u.id === who.unitId);
    const answers: Answers = {};
    const other: OtherTexts = {};
    const ctx = { r, mood, lean: leanOf(who.unitId), customer: who.type === 'customer', day };
    for (const q of questions) {
      // Koşulu sağlanmayan soru gösterilmedi: anahtar hiç yazılmaz (boş geçti sayılmasın)
      if (q.logic && !isShown(q.logic.rules, q.logic.match, answers)) continue;
      const a = answerFor(q, ctx);
      answers[q.id] = a.value;
      if (a.other) other[q.id] = a.other;
    }
    return {
      id: `${src.id}-r${i}`, sourceId: src.id, day, unitId: who.unitId,
      dealerId: unit?.type === 'dealer' ? unit.id : null, personType: who.type, answers, other,
    };
  });
  cache.set(key, list);
  return list;
}
