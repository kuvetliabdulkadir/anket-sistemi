// Rapor sahte API'sinin veri katmanı: anketin kaynakları (gönderimler + otomatik kural), seçim, kilit ve anlık görüntü.
// Gizlilik kuralları burada uygulanır:
//   - anonimde toplam tamamlanan eşik altındaysa sonuç yok (kilitli, K16)
//   - anonimde sonuçlar eşik + k·N cevaplık anlık görüntüden üretilir; araya giren cevaplar sonraki güncellemeye kalır (K7)
//   - anonimde tek gönderim görünümü yalnız TÜM gönderimler eşik üstündeyse açılır (toplamdan fark alınamasın)
import { units } from '../data/org';
import { people } from '../data/people';
import { responsesOf, type ReportSource, type StoredResponse } from '../data/responses';
import { dailyCounts, deliveryOf, type StoredWave } from '../data/waves';
import type { StoredSurvey } from '../data/mySurveys';
import { rules } from './automations';
import { mine } from './surveyStore';
import { myWaves } from './waveStore';

const DAY = 86400000;
const REPORTABLE = ['active', 'finished', 'archived'];

function waveSource(w: StoredWave): ReportSource {
  const failed = new Set(w.failures.filter((f) => !f.retried).map((f) => f.personId));
  const days = dailyCounts(w).flatMap((d) => Array.from({ length: d.completed }, () => d.day));
  const d = deliveryOf(w);
  return {
    id: w.id, name: w.name, surveyId: w.surveyId, privacy: w.privacy,
    invited: w.recipientIds.length, completed: days.length, sent: d.delivered + d.failed + d.sent, delivered: d.delivered,
    startAt: w.startAt!, endAt: w.endAt, days,
    pool: w.recipientIds.filter((id) => !failed.has(id)).map((id) => {
      const p = people.find((x) => x.id === id)!;
      return { unitId: p.unitId, type: p.type };
    }),
  };
}

/** Otomatik kural: her tamamlanan olay bir cevap (davet = gönderilmiş olaylar) */
function ruleSources(s: StoredSurvey): ReportSource[] {
  return rules
    .filter((r) => r.config.surveyId === s.id && r.ownerId === s.ownerId)
    .map((r) => {
      const sent = r.events.filter((e) => e.result === 'sent' || e.result === 'completed');
      const done = r.events.filter((e) => e.result === 'completed').sort((a, b) => a.at.localeCompare(b.at));
      const dealerId = (name: string) => units.find((u) => u.name === name)?.id ?? 'u31';
      return {
        id: r.id, name: r.config.name, surveyId: s.id, privacy: 'named' as const,
        invited: sent.length, completed: done.length, sent: sent.length, delivered: sent.length,
        startAt: r.events.length ? r.events[r.events.length - 1].at : r.createdAt, endAt: null,
        days: done.map((e) => e.at.slice(0, 10) + 'T00:00:00.000Z'),
        pool: done.map((e) => ({ unitId: dealerId(e.dealer), type: 'customer' as const })),
      };
    });
}

export function sourcesOf(s: StoredSurvey): ReportSource[] {
  const ws = myWaves().filter((w) => w.surveyId === s.id && w.startAt && w.status !== 'draft' && w.status !== 'scheduled');
  return [...ws.map(waveSource), ...ruleSources(s)].sort((a, b) => a.startAt.localeCompare(b.startAt));
}

/** Raporu olan kendi anketleri */
export const reportSurveys = () => mine().filter((s) => REPORTABLE.includes(s.status) && sourcesOf(s).length > 0);
export const ownReport = (id: string) => reportSurveys().find((s) => s.id === id);

export interface Selection {
  survey: StoredSurvey;
  sources: ReportSource[];
  all: ReportSource[];
  waveId: string | null;
  anonymous: boolean;
  threshold: number;
  invited: number;
  completed: number;
  locked: boolean;
  /** Raporun hesaplandığı cevaplar (anonimde anlık görüntü) */
  responses: StoredResponse[];
  snapshot: { count: number; at: string; nextIn: number | null; limit?: 'scope' | 'wave' | null } | null;
  selectable: boolean; // gönderim seçici açık mı
}

export function select(s: StoredSurvey, waveId: string | null): Selection {
  const all = sourcesOf(s);
  const anonymous = s.settings.privacy === 'anonymous';
  // Eşik yalnız anonim ankette vardır. İsimlide kim ne cevapladı zaten görülüyor,
  // 0 verilince soru ve kırılım gizleme de devreden çıkar.
  const threshold = anonymous ? s.settings.threshold : 0;
  const selectable = all.length > 1 && (!anonymous || all.every((x) => x.completed >= threshold));
  const chosen = waveId && selectable ? all.filter((x) => x.id === waveId) : [];
  const sources = chosen.length ? chosen : all;
  const invited = sources.reduce((n, x) => n + x.invited, 0);
  const completed = sources.reduce((n, x) => n + x.completed, 0);
  const locked = anonymous && completed < threshold;
  const every = sources.flatMap((x) => responsesOf(x, s.sections)).sort((a, b) => a.day.localeCompare(b.day));
  let responses = locked ? [] : every;
  let snapshot: Selection['snapshot'] = null;
  if (anonymous && !locked) {
    const step = Math.max(s.settings.refreshEvery, 1);
    const count = threshold + Math.floor((completed - threshold) / step) * step;
    responses = every.slice(0, count);
    const at = Math.min(Date.now(), Date.parse(responses[responses.length - 1].day) + DAY - 60000);
    snapshot = { count, at: new Date(at).toISOString(), nextIn: step - ((completed - threshold) % step) };
  }
  return { survey: s, sources, all, waveId: chosen.length ? waveId : null, anonymous, threshold, invited, completed, locked, responses, snapshot, selectable };
}
