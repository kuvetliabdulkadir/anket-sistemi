// Anketlerim ekranının API'si: süzgeçli liste, durum sayıları, anket detayı ve satır eylemleri.
// Tasarım belgesi 7.2. Yalnız kişinin KENDİ anketleri döner (K2).
import { apiFetch } from './client';
import type { SurveyStatus, SurveySummary } from './surveys';
import type { PrivacyMode } from './types';

/* ---------- Liste ---------- */

/** Sekme: "all" = arşiv dışındaki hepsi */
export type SurveyTab = SurveyStatus | 'all';
export type SurveySort = 'updated' | 'created' | 'deadline' | 'title';
/** Oluşturma tarihine göre dönem */
export type SurveyPeriod = 'all' | '30d' | '90d' | 'year';

export interface SurveyListQuery {
  status: SurveyTab;
  q?: string;
  privacy?: PrivacyMode;
  categoryId?: string;
  period?: SurveyPeriod;
  sort?: SurveySort;
}

export interface SurveyListResult {
  items: SurveySummary[];
  /** Sekme sayıları: durum dışındaki süzgeçler uygulanmış hali */
  counts: Record<SurveyTab, number>;
}

/* ---------- Detay ---------- */

export interface SurveyVersionInfo {
  version: number;
  publishedAt: string | null; // null = taslak sürüm
}

export interface SurveyDetail extends SurveySummary {
  subtitle: string;
  threshold: number;
  publishedAt: string | null;
  versions: SurveyVersionInfo[];
}

/* ---------- İstekler ---------- */

function toParams(q: SurveyListQuery): string {
  const p = new URLSearchParams();
  Object.entries(q).forEach(([k, v]) => {
    if (v !== undefined && v !== '' && v !== 'all') p.set(k, String(v));
  });
  const s = p.toString();
  return s ? `?${s}` : '';
}

export const surveyListApi = {
  query: (q: SurveyListQuery) => apiFetch<SurveyListResult>(`/surveys/search${toParams(q)}`),
  detail: (id: string) => apiFetch<SurveyDetail>(`/surveys/${id}/detail`),
  /** Kopyalar: yeni taslak ("… (kopya)") */
  duplicate: (id: string) => apiFetch<{ id: string }>(`/surveys/${id}/duplicate`, { method: 'POST' }),
  archive: (ids: string[]) => apiFetch<{ count: number }>('/surveys/archive', { method: 'POST', body: { ids } }),
  unarchive: (id: string) => apiFetch<void>(`/surveys/${id}/unarchive`, { method: 'POST' }),
  /** Taslağı siler: kalıcı değil, pasife alınır (saklama süresi dolunca silinir) */
  remove: (id: string) => apiFetch<void>(`/surveys/${id}`, { method: 'DELETE' }),
  /** Aktif gönderimin son gününü uzatır */
  /** notify: isimli gönderimlerde doldurmayanlara SMS (hatırlatma hakkından sayılmaz — Faz 5 / 5.8) */
  extend: (id: string, deadline: string, notify = false) => apiFetch<void>(`/surveys/${id}/extend`, { method: 'POST', body: { deadline, notify } }),
  /** Aktif anketi erken bitirir (yeni cevap alınmaz) */
  close: (id: string) => apiFetch<void>(`/surveys/${id}/close`, { method: 'POST' }),
  /** Planlı gönderimleri iptal eder (taslağa döner); anket YAYINDA kalır (Faz 3, K4) */
  cancelSchedule: (id: string) => apiFetch<void>(`/surveys/${id}/cancel-schedule`, { method: 'POST' }),
  /** Doldurmayanlara hatırlatma (yalnız isimli ve aktif, K11) */
  remind: (id: string) => apiFetch<{ sent: number }>(`/surveys/${id}/remind`, { method: 'POST' }),
};
