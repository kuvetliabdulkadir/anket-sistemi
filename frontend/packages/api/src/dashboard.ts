// Genel Bakış (Dashboard) API'si — tasarım 7.1. İçerik yalnız kişinin KENDİ anketleri (admin dahil, K2).
// Her kart ayrı istek: biri hata verirse diğerleri çalışmaya devam eder.
import { apiFetch } from './client';

/** Dönem: KPI kartları, eğilim ve son gönderimler buna göre süzülür */
export type DashPeriod =
  | { kind: '30d' | 'quarter' | 'year' }
  | { kind: 'custom'; from: string; to: string }; // YYYY-AA-GG

function periodParams(p: DashPeriod): Record<string, string> {
  return p.kind === 'custom' ? { period: 'custom', from: p.from, to: p.to } : { period: p.kind };
}
const qs = (o: Record<string, string>) => `?${new URLSearchParams(o).toString()}`;

/* ---------- KPI kartları ---------- */

export interface Kpi {
  value: number;
  previous: number | null; // önceki eşit uzunluktaki dönem (yoksa null)
}

export interface DashSummary {
  activeSurveys: Kpi;
  invitesSent: Kpi;
  avgParticipation: Kpi; // yüzde (0–100); toplam olduğu için kilitli anketlerin katılımı da içindedir (tasarım 7.1)
  lockedSurveys: number; // sonuçları eşik bekleyen anket sayısı (anket sayısı; katılımcı sayısı değil)
  hasAnySurvey: boolean; // false → karşılama ekranı
}

/* ---------- Katılım eğilimi ---------- */

/** all = tüm anketlerim, automations = otomatik gönderimler, diğer = tek anket kimliği */
export type TrendScope = 'all' | 'automations' | string;
export type TrendUnit = 'week' | 'month'; // en küçük birim hafta: anonimde gün üzerinden kişi tahmini yapılamasın

export interface TrendPoint {
  start: string; // dönemin ilk günü (ISO); eksen etiketi ("H42" / "Eki") arayüzde biçimlenir
  sent: number; // bu dönemde gönderilen davet
  completed: number; // bu dönemde gönderilen davetlerden tamamlanan
  rate: number | null; // completed / sent (%); davet yoksa null
}

export interface TrendResult {
  points: TrendPoint[];
  threshold: number | null; // tek anket seçiliyse o anketin eşiği
}

/* ---------- Diğer kartlar ---------- */

export interface UpcomingItem {
  kind: 'scheduled' | 'ending';
  surveyId: string;
  title: string;
  at: string;
}

export interface RecentWave {
  id: string;
  surveyId: string;
  surveyTitle: string;
  sentAt: string;
  recipients: number;
  delivered: number;
  failed: number;
}

/** Gönderim karşılaştırması (24 Kasım): elle yapılmış son 6 gönderim, eskiden yeniye. */
export interface WaveCompare {
  id: string;
  surveyId: string;
  surveyTitle: string;
  sentAt: string;
  sent: number;
  completed: number;
  rate: number | null; // yüzde; davet yoksa null
  score: number | null; // ortalama puan 1–5 (ölçek soruları); eşik altı ya da ölçek yoksa null
  lowSample: boolean; // görünür cevap eşiğin altında: puan gösterilmez
}

export interface AutomationStats {
  ruleCount: number;
  sentLast7: number;
  rateLast7: number; // yüzde
  followUps: number; // "iletişime geçelim mi?" sorusuna Evet diyen ve takip bekleyen müşteri (K17-a); gerçekte Faz 4 / 4.11'e kadar 0
}

export interface SystemStatus {
  /** null: SMS sağlayıcısı kesinleşene kadar bakiye bilinmiyor (Faz 4, K13) */
  smsBalance: number | null;
  smsLow: boolean;
  pendingUsers: number;
  /** Parolası olan, etkin ama 2FA kurmamış yönetici sayısı */
  no2fa: number;
  /** SMS / WhatsApp / E-posta sırasıyla */
  channels: ChannelHealth[];
  scheduler: SchedulerHealth;
  /** Deneme hakkı biten otomatik işler: aksiyon tetikleyicisi + portal talebi (kapanmış aksiyonun talebi sayılmaz) */
  failedJobs: FailedJobs;
}

export interface FailedJobs {
  triggers: number;
  portal: number;
}

/** connected: gerçek sağlayıcı · test: deneme sürücüsü · env: e-posta .env yedeği · off: WhatsApp kapalı · none: hesap yok */
export interface ChannelHealth {
  channel: 'sms' | 'whatsapp' | 'email';
  state: 'connected' | 'test' | 'env' | 'off' | 'none';
  lastSuccessAt: string | null;
  lastErrorCode: string | null;
  /** WhatsApp webhook kuruluysa Meta'dan son bildirim anı (null: hiç gelmedi); kurulu değilse null */
  webhook?: { lastAt: string | null } | null;
}

/** Zamanlayıcı (dakikada bir tur): ok · late (5 dk'dan uzun tur yok) · error (son tur hatalı) · off · waiting (ilk tur bekleniyor) */
export interface SchedulerHealth {
  state: 'ok' | 'late' | 'error' | 'off' | 'waiting';
  lastRunAt: string | null;
  lastError: string | null;
}

/** Tek ankette eğilim için seçenek: kilitli anket listede görünür ama seçilemez */
export interface TrendSurveyOption {
  id: string;
  title: string;
  locked: boolean;
}

/* ---------- İstekler ---------- */

export const dashboardApi = {
  summary: (p: DashPeriod) => apiFetch<DashSummary>(`/dashboard/summary${qs(periodParams(p))}`),
  /** Kilitli anket tek başına istenirse 409 SURVEY_LOCKED */
  trend: (p: DashPeriod, scope: TrendScope, unit: TrendUnit) =>
    apiFetch<TrendResult>(`/dashboard/trend${qs({ ...periodParams(p), scope, unit })}`),
  trendOptions: () => apiFetch<TrendSurveyOption[]>('/dashboard/trend-options'),
  upcoming: () => apiFetch<UpcomingItem[]>('/dashboard/upcoming'),
  recentWaves: (p: DashPeriod) => apiFetch<RecentWave[]>(`/dashboard/recent-waves${qs(periodParams(p))}`),
  compare: (p: DashPeriod) => apiFetch<WaveCompare[]>(`/dashboard/compare${qs(periodParams(p))}`),
  /** Otomatik gönderim kuralı yoksa null */
  automations: () => apiFetch<AutomationStats | null>('/dashboard/automations'),
  /** Yalnız admin */
  system: () => apiFetch<SystemStatus>('/dashboard/system'),
  /** Yalnız admin: başarısız işleri yeniden kuyruğa alır, alınan sayıları döner */
  retryFailed: () => apiFetch<FailedJobs>('/dashboard/system/retry-failed', { method: 'POST' }),
};
