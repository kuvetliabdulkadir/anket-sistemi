// Genel Bakış için hayali veri hesabı: dönem aralığı, haftalık/aylık katılım serisi.
// Kural: davet gönderildiği haftaya yazılır; "tamamlanan" o haftanın davetlerinden tamamlananlardır
// (kohort). Böylece oran %100'ü geçmez. Otomatik gönderimler (müşteri anketi) her hafta sentetik üretilir.
// Son gönderimler kartı gönderim deposundan okunur (handlers/waveStore.ts).
import type { TrendPoint, TrendUnit } from '../../dashboard';
import type { StoredSurvey } from './mySurveys';
import { createRandom } from './random';

const DAY = 86400000;

/** Haftanın ilk günü (pazartesi 00:00, yerel saat) */
export function weekStart(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}
function monthStart(t: number): number {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
}

/** Adres parametrelerinden [başlangıç, bitiş] (ms) */
export function resolvePeriod(p: URLSearchParams): [number, number] {
  const now = Date.now();
  const kind = p.get('period') ?? '30d';
  if (kind === 'custom') {
    const from = Date.parse(`${p.get('from')}T00:00:00`);
    const to = Date.parse(`${p.get('to')}T23:59:59`);
    if (!Number.isNaN(from) && !Number.isNaN(to) && from <= to) return [from, Math.min(to, now)];
  }
  const d = new Date(now);
  if (kind === 'quarter') return [new Date(d.getFullYear(), Math.floor(d.getMonth() / 3) * 3, 1).getTime(), now];
  if (kind === 'year') return [new Date(d.getFullYear(), 0, 1).getTime(), now];
  return [now - 30 * DAY, now];
}

/** Bir anketin gönderimi var mı (taslak ve planlı anketin daveti yoktur) */
export const hasWave = (s: StoredSurvey) =>
  !!s.publishedAt && s.invited > 0 && ['active', 'finished', 'archived'].includes(s.status);

/** Otomatik gönderimlerin haftalık serisi: son 2 yıl, tohumlu (her açılışta aynı) */
function automationWeeks(): Map<number, { sent: number; completed: number }> {
  const m = new Map<number, { sent: number; completed: number }>();
  const thisWeek = weekStart(Date.now());
  for (let i = 0; i < 104; i += 1) {
    const r = createRandom(9000 + i);
    const sent = r.int(60, 110);
    m.set(thisWeek - i * 7 * DAY, { sent, completed: Math.round(sent * (0.45 + r.next() * 0.2)) });
  }
  return m;
}
const AUTO = automationWeeks();

/** Haftalık kova: anketlerin davetleri + (istenirse) otomatik gönderimler */
function weekly(surveys: StoredSurvey[], withAuto: boolean) {
  const m = new Map<number, { sent: number; completed: number }>();
  const add = (w: number, sent: number, completed: number) => {
    const cur = m.get(w) ?? { sent: 0, completed: 0 };
    m.set(w, { sent: cur.sent + sent, completed: cur.completed + completed });
  };
  surveys.filter(hasWave).forEach((s) => add(weekStart(Date.parse(s.publishedAt!)), s.invited, s.completed));
  if (withAuto) AUTO.forEach((v, w) => add(w, v.sent, v.completed));
  return m;
}

/** Dönem içindeki her hafta/ay için nokta (davet yoksa oran null) */
export function series(surveys: StoredSurvey[], withAuto: boolean, unit: TrendUnit, [from, to]: [number, number]): TrendPoint[] {
  const weeks = weekly(surveys, withAuto);
  const buckets = new Map<number, { sent: number; completed: number }>();
  const startOf = unit === 'week' ? weekStart : monthStart;

  // Boş dönemler de eksende görünsün diye önce tüm kovaları aç
  for (let t = startOf(from); t <= to; t = unit === 'week' ? t + 7 * DAY : new Date(new Date(t).setMonth(new Date(t).getMonth() + 1)).getTime()) {
    buckets.set(t, { sent: 0, completed: 0 });
  }
  weeks.forEach((v, w) => {
    if (w < weekStart(from) || w > to) return;
    const b = buckets.get(startOf(w));
    if (b) {
      b.sent += v.sent;
      b.completed += v.completed;
    }
  });
  return [...buckets.entries()].map(([t, v]) => ({
    start: new Date(t).toISOString(),
    sent: v.sent,
    completed: v.completed,
    rate: v.sent ? Math.round((v.completed / v.sent) * 100) : null,
  }));
}

/** Dönemin toplamları (KPI kartları için) */
export function totals(surveys: StoredSurvey[], withAuto: boolean, range: [number, number]) {
  const pts = series(surveys, withAuto, 'week', range);
  const sent = pts.reduce((n, p) => n + p.sent, 0);
  const completed = pts.reduce((n, p) => n + p.completed, 0);
  return { sent, rate: sent ? Math.round((completed / sent) * 100) : 0 };
}

/** O anda aktif olan anket sayısı */
export function activeAt(surveys: StoredSurvey[], t: number): number {
  return surveys.filter((s) => hasWave(s) && Date.parse(s.publishedAt!) <= t && (!s.deadline || Date.parse(s.deadline) >= t)).length;
}
