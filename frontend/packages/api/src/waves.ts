// Gönderimler (dalgalar) API'si — tasarım 7.4.1 liste ve 7.4.3 detay. Yalnız kişinin KENDİ gönderimleri (K2).
// Gizlilik: anonim gönderimde kimin doldurduğu hiç gelmez; sonuçlar eşik altındaysa katılım sayısı da gelmez (K6, K16).
import { apiFetch } from './client';
import type { PrivacyMode } from './types';

/* ---------- Ortak ---------- */

/** Taslak = sihirbazda kaydedilmiş, başlatılmamış; Gönderiliyor = mesajlar kuyruktan çıkıyor */
export type WaveStatus = 'draft' | 'scheduled' | 'sending' | 'completed' | 'stopped';
export type Channel = 'sms' | 'whatsapp' | 'email';

/** Liste satırı */
export interface WaveSummary {
  id: string;
  name: string; // "Çalışan Bağlılık Anketi — 13 Ekim"
  surveyId: string;
  surveyTitle: string;
  status: WaveStatus;
  privacy: PrivacyMode;
  channels: Channel[];
  recipients: number; // tekil kişi
  delivered: number; // iletildi
  failed: number; // iletilemedi
  /** Tamamlanan sayısı. Taslak/planlıda veya sonuçlar kilitliyken (anonim, eşik altı) null */
  completed: number | null;
  locked: boolean;
  startAt: string | null; // taslakta null
  endAt: string | null; // son gün
  updatedAt: string;
  /** tekrarlayan gönderimin dönemi (Faz 6); adı zaten "… — 3. dönem" */
  recurrence?: { id: string; periodNo: number } | null;
}

/* ---------- Liste ---------- */

export type WavePeriod = 'all' | '30d' | '90d' | 'year';

export interface WaveListQuery {
  status: WaveStatus | 'all';
  surveyId?: string;
  period?: WavePeriod; // başlangıç tarihine göre (taslaklar her dönemde görünür)
}

export interface WaveListResult {
  items: WaveSummary[];
  /** Anket süzgeci için: gönderimi olan anketler */
  surveys: { id: string; title: string }[];
}

/* ---------- Detay ---------- */

/** Teslim hunisi: Kuyrukta → Gönderildi → İletildi (+ Başarısız) */
export interface DeliveryStats {
  queued: number;
  sent: number; // operatöre verildi, iletim bekleniyor
  delivered: number;
  /** okundu: iletildi içinde sayılır; yalnız WhatsApp bildirir (webhook) */
  read?: number;
  failed: number;
}

export type FailReason =
  | 'invalid_number' | 'operator_rejected' | 'no_consent' | 'no_phone'
  | 'not_on_whatsapp' | 'wa_blocked' | 'template_rejected'
  | 'no_email' | 'invalid_email' | 'email_suppressed' | 'smtp_rejected' | 'channel_off'
  | 'smtp_auth_failed' | 'smtp_connection_failed' | 'undelivered' | 'temporary' | 'sms_auth_failed' | 'sms_no_balance' | 'wa_failed' | 'unknown';

export interface FailedMessage {
  personId: string;
  name: string;
  phoneLast4: string | null; // tam numara gelmez
  email: string | null;
  channel: Channel; // başarısız son mesajın kanalı
  reason: FailReason;
  emailSkipped?: 'suppressed' | 'channel_off' | 'no_consent' | 'no_email';
  retried: boolean; // yeniden gönderim kuyruğa alındı
  /** hata kişi bilgisinden / izninden ve sonradan düzeltildi (güncel bilgiyle gönderilebilir) */
  fixed: boolean;
  /** yeniden gönderilemiyorsa sebebi; null = "Yeniden gönder" açık */
  block: 'closed' | 'queued' | 'inactive' | 'no_channel' | null;
}

/** İsimli gönderimde katılımcı satırı (anonimde bu liste hiç yoktur) */
export interface Recipient {
  personId: string;
  name: string;
  unit: string;
  delivery: 'queued' | 'sent' | 'delivered' | 'failed';
  state: 'completed' | 'pending' | 'expired';
}

/** Teslim listesi: anonimde de vardır ama doldurma bilgisi taşımaz */
export interface DeliveryRow {
  personId: string;
  name: string;
  unit: string;
  delivery: Recipient['delivery'];
}

export interface Reminder {
  at: string;
  status: 'sent' | 'planned';
  count: number | null; // gönderilen kişi (planlıda null)
}

export interface WaveDetail extends WaveSummary {
  threshold: number;
  smsText: string | null;
  emailSubject: string | null; // e-posta konusu bu gönderime özel değiştirildiyse
  emailBody: string | null;
  reminder: { everyDays: number; maxCount: number } | null; // yalnız isimli (K11)
  delivery: DeliveryStats;
  /** Çok kanallı: mod ve kanal başına davet mesajları (sırayla; yedek mesajlar kendi kanalında) */
  sendMode?: 'sequential' | 'all';
  channelStats?: ({ channel: Channel } & DeliveryStats)[];
  reminders: Reminder[];
  /** Günlük katılım (toplu). Kilitliyken null */
  daily: { day: string; completed: number }[] | null;
}

/* ---------- İstekler ---------- */

function toParams(q: WaveListQuery): string {
  const p = new URLSearchParams();
  Object.entries(q).forEach(([k, v]) => {
    if (v !== undefined && v !== '' && v !== 'all') p.set(k, String(v));
  });
  const s = p.toString();
  return s ? `?${s}` : '';
}

export const wavesApi = {
  list: (q: WaveListQuery) => apiFetch<WaveListResult>(`/waves${toParams(q)}`),
  get: (id: string) => apiFetch<WaveDetail>(`/waves/${id}`),
  failed: (id: string) => apiFetch<FailedMessage[]>(`/waves/${id}/failed`),
  /** Yalnız isimli gönderim; anonimde 403 */
  recipients: (id: string) => apiFetch<Recipient[]>(`/waves/${id}/recipients`),
  /** Kişi bazında teslim (doldurma bilgisi yok) */
  deliveries: (id: string) => apiFetch<DeliveryRow[]>(`/waves/${id}/deliveries`),
  /** Gönderilmemiş mesajlar iptal edilir */
  stop: (id: string) => apiFetch<void>(`/waves/${id}/stop`, { method: 'POST' }),
  /** notify: doldurmayanlara SMS (yalnız isimli; hatırlatma hakkından sayılmaz — Faz 5 / 5.8) */
  extend: (id: string, endAt: string, notify = false) => apiFetch<void>(`/waves/${id}/extend`, { method: 'POST', body: { endAt, notify } }),
  /** Yalnız isimli: doldurmayanlara ek hatırlatma */
  remindNow: (id: string) => apiFetch<{ sent: number }>(`/waves/${id}/remind`, { method: 'POST' }),
  retryFailed: (id: string, personIds: string[]) =>
    apiFetch<{ queued: number }>(`/waves/${id}/retry`, { method: 'POST', body: { personIds } }),
  /** Planlı gönderimi iptal eder (taslağa döner) */
  cancel: (id: string) => apiFetch<void>(`/waves/${id}/cancel`, { method: 'POST' }),
};
