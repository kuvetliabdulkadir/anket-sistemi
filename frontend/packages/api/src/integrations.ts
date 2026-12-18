// Kişi kaynağı (şirket sisteminden kişi/birim senkronu) ve olay kaynağı (gelen olay istekleri) API'si.
// İkisi de yalnız süper yönetici. Gizli değerler (anahtar, imza) geri okunmaz: yalnız "ayarlı mı" + son 4 hane gelir.
import { apiFetch } from './client';

/* ---------- Kişi kaynağı ---------- */
export type SyncStatus = 'ok' | 'blocked' | 'failed';
export type SyncInterval = 0 | 15 | 60 | 360 | 1440;

export interface PeopleSourceFields {
  firstName: string; lastName: string; phone: string; externalRef: string; unit: string; email: string; type: string;
}
export interface PeopleSourceUnitFields { code: string; name: string; parent: string; type: string }

export interface PeopleSourceView {
  enabled: boolean;
  baseUrl: string;
  secretSet: boolean;
  secretLast4: string | null;
  peoplePath: string;
  unitsPath: string; // boşsa birimler çekilmez
  fields: PeopleSourceFields;
  unitFields: PeopleSourceUnitFields;
  defaultType: string;
  defaultUnitType: string;
  intervalMinutes: SyncInterval;
  deactivateMissing: boolean;
  lastRunAt: string | null;
  lastStatus: SyncStatus | null;
  lastError: string | null;
  lastBatchId: string | null;
}
/** Kaydetme gövdesi: durum alanları gönderilmez (400); secret boşsa kayıtlı anahtar korunur */
export type PeopleSourceBody = Omit<PeopleSourceView, 'secretSet' | 'secretLast4' | 'lastRunAt' | 'lastStatus' | 'lastError' | 'lastBatchId'> & { secret?: string };

export interface PeopleSourceTest {
  ok: boolean;
  error: string | null; // Türkçe hazır metin
  people: number | null;
  units: number | null;
  sample: { name: string; phoneLast4: string; externalRef: string; unit: string; unitFound: boolean }[];
}
export interface PeopleSourceRunResult {
  status: SyncStatus;
  error: string | null;
  units: { batchId: string; created: number; updated: number; skipped: number; errors: number } | null;
  people: { batchId: string; received: number; added: number; updated: number; unchanged: number; skipped: number; deactivated: number; errors: number } | null;
  blocked: { missing: number; total: number } | null; // emniyet eşiği: pasife düşecek kişi sayısı
}
export interface PeopleSourceRun {
  id: string; at: string; entity: 'people' | 'units'; state: string;
  added: number; updated: number; skipped: number; deactivated: number; errors: number;
}
export interface PeopleSourceIssue { rowNo: number; name: string; outcome: string | null; reason: string }

/** 422 {baseUrl|secret|peoplePath|'fields.phone'|'fields.firstName'|'fields.unit'|intervalMinutes: required|format|range}; 409 SYNC_RUNNING / SYNC_NOT_BLOCKED */
export const peopleSourceApi = {
  get: () => apiFetch<PeopleSourceView>('/settings/people-source'),
  save: (body: PeopleSourceBody) => apiFetch<PeopleSourceView>('/settings/people-source', { method: 'PUT', body }),
  /** Hiçbir şey yazmaz */
  test: () => apiFetch<PeopleSourceTest>('/settings/people-source/test', { method: 'POST' }),
  run: () => apiFetch<PeopleSourceRunResult>('/settings/people-source/run', { method: 'POST' }),
  /** Emniyet eşiğinde duran çalışmayı onaylar */
  confirm: (runId: string) => apiFetch<PeopleSourceRunResult>(`/settings/people-source/runs/${runId}/confirm`, { method: 'POST' }),
  runs: () => apiFetch<{ items: PeopleSourceRun[] }>('/settings/people-source/runs'),
  issues: (runId: string) => apiFetch<{ items: PeopleSourceIssue[] }>(`/settings/people-source/runs/${runId}/issues`),
};

/* ---------- Olay kaynağı ---------- */
export type EventRequestStatus = 'ok' | 'partial' | 'rejected' | 'bad_signature' | 'needs_confirm' | 'skipped' | 'unauthorized';
export interface EventRequestRow {
  id: string; at: string; keyName: string | null; eventType: string | null;
  skipDetails?: { row: number; reason: string }[] | null;
  rows: number; accepted: number; skipped: number; status: EventRequestStatus; error: string | null;
}
export interface EventSourceStats { reasons?: Record<string, number>; requests: number; accepted: number; skipped: number; failed: number }
export interface EventSourceView {
  signatureSet: boolean;
  signatureLast4: string | null;
  keys: { id: string; name: string; prefix: string; lastUsedAt: string | null }[];
  lastEventAt: string | null;
  stats24h: EventSourceStats;
  stats7d: EventSourceStats;
  recent: EventRequestRow[];
}

export const eventSourceApi = {
  get: () => apiFetch<EventSourceView>('/settings/event-source'),
  /** Seçili dönemde hatalı (failed) ya da satırı atlanan (skipped) istekler; en çok 500 */
  requests: (type: 'failed' | 'skipped', hours: 24 | 168) =>
    apiFetch<EventRequestRow[]>(`/settings/event-source/requests?type=${type}&hours=${hours}`),
  /** İmza anahtarı yalnız bu yanıtta görünür */
  createSignature: () => apiFetch<{ secret: string }>('/settings/event-source/signature', { method: 'POST' }),
  removeSignature: () => apiFetch<void>('/settings/event-source/signature', { method: 'DELETE' }),
};
