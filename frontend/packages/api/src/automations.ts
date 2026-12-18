// Otomatik gönderimler (olay tetiklemeli kurallar) API'si — tasarım 7.4.4, K15.
// Otomatik gönderim HER ZAMAN isimlidir (K15-a). Takip listesi yalnız "iletişime geçelim mi?" sorusuna
// Evet diyen müşterileri içerir ve ayrı "Müşteri takibi" yetkisi ister (K17-a).
import { apiFetch } from './client';
import type { Channel, DeliveryStats } from './waves';

export type RuleStatus = 'active' | 'paused' | 'draft';

/**
 * Dış sistemden gelen bir seçenek. Kod kuralda saklanır, etiket ekranda görünür:
 * ERP'nin kendi kodları bizim adlarımıza uymadığı için eşleme burada tutulur.
 */
export interface Secenek {
  code: string;
  label: string;
}

/** Olay kataloğu: koda gömülü değil, entegrasyondan okunur */
export interface EventType {
  type: string; // sale_completed …
  label: string; // "Satış tamamlandı"
  categories: Secenek[]; // işlem türü süzgeci için
  /** Olay yerine kişinin bir tarih alanını temel alır (ör. işe giriş). Gecikme o tarihten sayılır. */
  personDateField?: string | null;
  /** Kurumun kendi işlem türü (Excel'den gelen); kategori süzgeci yoktur */
  custom?: boolean;
}

export interface RuleConfig {
  name: string;
  surveyId: string | null;
  eventType: string;
  units: string[]; // bayi/birim süzgeci (boş = kapsamın tamamı)
  personType: string; // meta.audiences içindeki kod
  category: string | null;
  createMissing: boolean; // olayda gelen kişi sistemde yoksa müşteri olarak oluştur
  delay: { kind: 'hours' | 'nextDay' | 'days'; hours: number; days: number; time: string }; // time: "10:00"
  window: { from: string; to: string } | null; // gönderim saat penceresi
  validFrom: string | null;
  validTo: string | null;
  frequencyDays: number | null; // aynı kişiye bu kuraldan en fazla N günde bir
  recentDays: number | null; // kişi son N günde başka anket aldıysa gönderme
  linkDays: number;
  reminder: { enabled: boolean; afterDays: number }; // en fazla 1 (K11-a)
  channels: Channel[]; // öncelik sırasıyla; varsayılan ['sms']
  sendMode: 'sequential' | 'all';
  smsTemplateId: string;
  smsText: string; // yalnız sms seçiliyse zorunlu, {link} içermeli
  waTemplateId: string | null;
  emailTemplateId: string | null;
  emailSubject: string | null; // elle değiştirilmiş e-posta metni (ikisi birlikte dolu/boş; boşsa şablon)
  emailBody: string | null;
  followUp: { enabled: boolean; npsMax: number; scaleMax: number }; // düşük puan süzgeci varsayılanı
  /**
   * Kişinin bu olaydaki kaçıncı tekrarı (K17): null = hepsi. Ör. yalnız ilk alışveriş {min:1,max:1}.
   * withinDays: yalnız son N gündeki olaylar sayılır; sameCategory: yalnız aynı işlem türü.
   */
  occurrence: { min: number; max: number | null; withinDays: number | null; sameCategory: boolean } | null;
}

export interface RuleSummary {
  id: string;
  name: string;
  surveyId: string | null;
  surveyTitle: string;
  eventLabel: string;
  scopeLabel: string;
  status: RuleStatus;
  last7: { events: number; sent: number; skipped: number };
  rate: number | null; // katılım oranı (%); anonim kuralda hep null
  privacy: 'named' | 'anonymous';
  /** Duraklatılmışsa: sebep, kim (boş = sistem ya da bilinmiyor), ne zaman. */
  pause: RulePause | null;
}

export type RulePauseReason = 'manual' | 'permission' | 'anonymous';
export interface RulePause {
  reason: RulePauseReason | null;
  by: string | null;
  at: string | null;
}

export interface RuleDetail extends RuleSummary {
  config: RuleConfig;
  conflict: boolean; // aynı olay ve kapsamda başka aktif kural var
}

export type EventResult = 'planned' | 'sent' | 'completed' | 'skipped';
export type SkipReason = 'frequency' | 'no_phone' | 'no_consent' | 'filter' | 'paused' | 'recent';

export interface EventLogRow {
  id: string;
  at: string;
  eventLabel: string;
  customer: string;
  phoneMasked: string; // "•• 1234"
  dealer: string;
  result: EventResult;
  skipReason: SkipReason | null;
  followUp: boolean; // izin verdi ve takip listesinde
}

export interface RuleStats {
  delivery: DeliveryStats;
  sent: number;
  completed: number;
  responders: { name: string; dealer: string; at: string }[]; // isimli: kim cevapladı (cevap içeriği yok)
}

export type FollowStatus = 'new' | 'called' | 'resolved';
export interface FollowUpRow {
  id: string;
  customer: string;
  phoneMasked: string;
  dealer: string;
  txDate: string;
  scores: { label: string; value: number; max: number }[];
  comment: string | null;
  low: boolean; // düşük puan
  status: FollowStatus;
  note: string;
}

export interface AutomationMeta {
  events: EventType[];
  audiences: Secenek[]; // "kime": müşteri, çalışan, bayi çalışanı… entegrasyonla genişler
  eventSourceConnected: boolean; // şirket sistemi bağlı değilse Excel işlem listesiyle çalışır
  canFollowUp: boolean;
  defaults: RuleConfig; // yeni kuralın başlangıç değerleri
  limits: { delayDaysMax: number }; // gecikme en çok kaç gün
}

export type StatsPeriod = 'week' | 'month';

export const automationsApi = {
  meta: () => apiFetch<AutomationMeta>('/automations/meta'),
  list: () => apiFetch<RuleSummary[]>('/automations'),
  get: (id: string) => apiFetch<RuleDetail>(`/automations/${id}`),
  /** Yeni kural (taslak veya etkin) */
  create: (config: RuleConfig, activate: boolean) => apiFetch<{ id: string }>('/automations', { method: 'POST', body: { config, activate } }),
  update: (id: string, config: RuleConfig, activate: boolean) =>
    apiFetch<void>(`/automations/${id}`, { method: 'PUT', body: { config, activate } }),
  pause: (id: string) => apiFetch<void>(`/automations/${id}/pause`, { method: 'POST' }),
  resume: (id: string) => apiFetch<void>(`/automations/${id}/resume`, { method: 'POST' }),
  duplicate: (id: string) => apiFetch<{ id: string }>(`/automations/${id}/duplicate`, { method: 'POST' }),
  /** Son 30 günde bu kurala uyacak olay sayısı (tahmin) */
  estimate: (config: RuleConfig) => apiFetch<{ events: number }>('/automations/estimate', { method: 'POST', body: config }),
  events: (id: string) => apiFetch<EventLogRow[]>(`/automations/${id}/events`),
  stats: (id: string, period: StatsPeriod) => apiFetch<RuleStats>(`/automations/${id}/stats?period=${period}`),
  /** Yalnız "Müşteri takibi" yetkisiyle; her açılış loglanır */
  followUps: (id: string) => apiFetch<FollowUpRow[]>(`/automations/${id}/follow-ups`),
  updateFollowUp: (id: string, rowId: string, patch: { status?: FollowStatus; note?: string }) =>
    apiFetch<void>(`/automations/${id}/follow-ups/${rowId}`, { method: 'PUT', body: patch }),
  /** Kendi numarasına test olayı (sonuçlara karışmaz) */
  sendTestEvent: (id: string) => apiFetch<void>(`/automations/${id}/test-event`, { method: 'POST' }),
  /** Yalnız tanıtım: canlı örnek satış olayı düşürür */
  demoEvent: (id: string) => apiFetch<void>(`/automations/${id}/demo-event`, { method: 'POST' }),
};
