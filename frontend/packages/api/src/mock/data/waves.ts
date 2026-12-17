// Tanıtımdaki örnek gönderimler (dalgalar): örnek anketlerden üretilir, kişiler hayali kişi listesinden seçilir.
// Yeni başlatılan gönderimde iletim zamanla ilerler (canlı görünsün diye): ~8 sn'de gönderilir, ~20 sn'de iletilir.
import type { Channel, DeliveryStats, FailReason, WaveStatus } from '../../waves';
import type { PrivacyMode } from '../../types';
import type { StoredSurvey } from './mySurveys';
import { people } from './people';
import { createRandom } from './random';

export interface StoredWave {
  id: string;
  ownerId: string;
  surveyId: string;
  name: string;
  status: WaveStatus;
  privacy: PrivacyMode;
  channels: Channel[];
  recipientIds: string[];
  failures: { personId: string; reason: FailReason; retried: boolean }[];
  /** Tamamlayanlar YALNIZ isimli gönderimde tutulur; anonimde yalnız sayı (completedCount) */
  completedIds: string[];
  completedCount: number;
  startAt: string | null;
  endAt: string | null;
  sendingSince: number | null; // canlı iletim benzetimi (ms)
  stoppedAt: string | null;
  smsText: string | null;
  reminder: { everyDays: number; maxCount: number } | null;
  remindersSent: { at: string; count: number }[];
  createdAt: string;
  updatedAt: string;
  draft: unknown; // sihirbaz taslağı (Adım 5b)
}

const DAY = 86400000;
const SEND_MS = 8000;
const DELIVER_MS = 20000;
const REASONS: FailReason[] = ['invalid_number', 'operator_rejected', 'no_consent'];

export const waveName = (title: string, iso: string) =>
  `${title} — ${new Date(iso).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' })}`;

export const DEFAULT_SMS = 'Merhaba {ad}, {anket_adi} anketimize katılımınızı rica ederiz: {link} Son gün: {son_tarih}';

/** n kişi seç: önce çalışanlar (çalışan anketleri), yetmezse diğer türler; tohuma göre farklı başlangıç */
function pick(n: number, seed: number): string[] {
  const act = people.filter((p) => p.active);
  const emp = act.filter((p) => p.type === 'employee');
  const pool = [...emp, ...act.filter((p) => p.type !== 'employee')];
  const start = createRandom(seed).int(0, Math.max(0, emp.length - n));
  return pool.slice(start, start + Math.min(n, pool.length)).map((p) => p.id);
}

interface Seed {
  survey: StoredSurvey;
  failed: number;
  status?: WaveStatus;
  channels?: Channel[];
  recipients?: number;
  completed?: number;
  id?: string;
  name?: string;
}

function make({ survey: s, failed, status, channels, recipients, completed, id, name }: Seed): StoredWave {
  const start = s.status === 'scheduled' ? s.scheduledAt! : s.publishedAt!;
  const n = recipients ?? (s.status === 'scheduled' ? 84 : s.invited);
  const ids = pick(n, s.id.length * 31 + n);
  const named = s.settings.privacy === 'named';
  const done = completed ?? s.completed;
  const r = createRandom(n * 7 + failed);
  // slice(-0) tüm diziyi döndürür; başarısız yoksa boş liste
  const failures = (failed ? ids.slice(-failed) : []).map((personId) => ({ personId, reason: channels?.[0] === 'email' ? 'smtp_auth_failed' as const : r.pick(REASONS), retried: false }));
  return {
    id: id ?? `wave-${s.id}`,
    ownerId: s.ownerId,
    surveyId: s.id,
    name: name ?? waveName(s.title, start),
    status: status ?? (s.status === 'scheduled' ? 'scheduled' : 'completed'),
    privacy: s.settings.privacy,
    channels: channels ?? ['sms'],
    recipientIds: ids,
    failures,
    // İsimlide kim doldurdu tutulur (iletilemeyenler doldurmuş olamaz)
    completedIds: named ? ids.slice(0, done) : [],
    completedCount: done,
    startAt: start,
    endAt: s.deadline,
    sendingSince: null,
    stoppedAt: status === 'stopped' ? new Date(Date.parse(start) + 2 * DAY).toISOString() : null,
    smsText: channels?.includes('sms') === false ? null : DEFAULT_SMS,
    reminder: named ? { everyDays: 3, maxCount: 2 } : null,
    remindersSent: named && s.status !== 'scheduled' ? [{ at: new Date(Date.parse(start) + 3 * DAY).toISOString(), count: Math.max(n - done - failed, 0) }] : [],
    createdAt: start,
    updatedAt: start,
    draft: null,
  };
}

/** Örnek anketlerden gönderimler (anket başına bir dalga + birkaç ek örnek) */
export function seedWaves(surveys: StoredSurvey[]): StoredWave[] {
  const s = (id: string) => surveys.find((x) => x.id === id)!;
  const list = [
    make({ survey: s('srv-1'), failed: 3 }),
    make({ survey: s('srv-4'), failed: 4 }),
    make({ survey: s('srv-5'), failed: 0, channels: ['sms'] }),
    make({ survey: s('srv-6'), failed: 0, channels: ['sms'] }),
    make({ survey: s('srv-7'), failed: 6, recipients: 150, completed: 131 }), // pilotla birlikte 180/140
    make({ survey: s('srv-8'), failed: 1, channels: ['sms'] }),
    make({ survey: s('srv-9'), failed: 2 }),
    make({ survey: s('srv-10'), failed: 5 }),
    make({ survey: s('srv-12'), failed: 2, channels: ['email'] }),
    // eNPS'in pilot dalgası yarıda durduruldu
    make({ survey: s('srv-7'), failed: 0, status: 'stopped', recipients: 30, completed: 9, id: 'wave-srv-7-pilot', name: 'eNPS — Pilot (Kalite)' }),
  ];
  // Pilot, ana gönderimden 2 hafta önce yapıldı (raporda "önceki gönderime göre" karşılaştırması için)
  const pilot = list[list.length - 1];
  const pStart = Date.parse(pilot.startAt!) - 14 * DAY;
  Object.assign(pilot, {
    startAt: new Date(pStart).toISOString(), endAt: new Date(pStart + 7 * DAY).toISOString(), stoppedAt: new Date(pStart + 2 * DAY).toISOString(),
    createdAt: new Date(pStart).toISOString(), updatedAt: new Date(pStart + 2 * DAY).toISOString(),
  });
  // Sihirbazda kaydedilmiş, başlatılmamış taslak
  const draft = make({ survey: s('srv-1'), failed: 0, recipients: 0, completed: 0, id: 'wave-draft-1', name: 'Çalışan Bağlılık Anketi — Bayi ekipleri', status: 'draft' });
  Object.assign(draft, { startAt: null, endAt: null, createdAt: new Date(Date.now() - DAY).toISOString(), updatedAt: new Date(Date.now() - DAY).toISOString() });
  return [...list, draft];
}

/** Teslim hunisi. Gönderiliyor durumunda geçen süreye göre ilerler; bitince durum "Tamamlandı" olur. */
export function deliveryOf(w: StoredWave): DeliveryStats {
  const total = w.recipientIds.length;
  const failed = w.failures.filter((f) => !f.retried).length;
  if (w.status === 'draft' || w.status === 'scheduled') return { queued: total, sent: 0, delivered: 0, failed: 0 };
  if (w.status === 'sending' && w.sendingSince !== null) {
    const t = Date.now() - w.sendingSince;
    const out = Math.round(total * Math.min(1, t / SEND_MS)); // kuyruktan çıkan
    const fin = Math.round(total * Math.min(1, t / DELIVER_MS)); // sonuçlanan
    const f = Math.round(failed * (fin / Math.max(total, 1)));
    return { queued: total - out, sent: out - fin, delivered: fin - f, failed: f };
  }
  if (w.status === 'stopped') {
    // Durdurulunca gönderilmemişler iptal edilir: tanıtımda yarısı iletilmiş sayılır
    const half = Math.ceil(total * 0.4);
    return { queued: 0, sent: 0, delivered: half - failed, failed };
  }
  return { queued: 0, sent: 0, delivered: total - failed, failed };
}

/** Benzetim süresi dolan "Gönderiliyor" dalgasını "Tamamlandı" yapar */
export function settle(w: StoredWave) {
  if (w.status === 'sending' && w.sendingSince !== null && Date.now() - w.sendingSince >= DELIVER_MS) {
    w.status = 'completed';
    w.sendingSince = null;
  }
}

/** Günlük katılım (toplu): tamamlananlar başlangıçtan itibaren azalan şekilde dağıtılır. Rapor da aynı günleri kullanır. */
export function dailyCounts(w: StoredWave): { day: string; completed: number }[] {
  if (!w.startAt) return [];
  const start = Date.parse(w.startAt);
  const end = Math.min(Date.now(), Date.parse(w.endAt ?? new Date().toISOString()), w.stoppedAt ? Date.parse(w.stoppedAt) : Infinity);
  const days = Math.max(1, Math.ceil((end - start) / DAY));
  const r = createRandom(w.recipientIds.length + days);
  const weights = Array.from({ length: days }, (_, i) => (1 / (i + 1)) * (0.7 + r.next() * 0.6));
  const sum = weights.reduce((a, b) => a + b, 0);
  let left = w.completedCount;
  return weights.map((wt, i) => {
    const n = i === days - 1 ? left : Math.min(left, Math.round((wt / sum) * w.completedCount));
    left -= n;
    return { day: new Date(start + i * DAY).toISOString(), completed: n };
  });
}
