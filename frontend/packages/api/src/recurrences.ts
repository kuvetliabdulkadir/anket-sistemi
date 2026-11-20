// Tekrarlayan gönderim (Faz 6 / 6.6–6.7). Tanım sihirbazdan açılır (WaveBody.recurrence);
// her dönemin gönderimini sunucudaki zamanlayıcı açar. Sunucu: backend-nest/src/modules/dispatch
// (recurrence.service.ts). Sahte karşılığı: mock/handlers/recurrences.ts.
import { apiFetch } from './client';

export type Cadence = 'monthly' | 'quarterly' | 'semiannual' | 'yearly' | 'weeks';
export type RecurrenceStatus = 'active' | 'paused' | 'ended';
/** Duraklama sebebi: elle, tanımlayanın izni gitti, anket yayında değil */
export type PauseReason = 'manual' | 'permission' | 'survey';

/** Sihirbaz gövdesindeki tekrar ayarı (ilk dönem ve açık kalma süresi startAt / endAt'ten) */
export interface RecurrenceBody {
  cadence: Cadence;
  everyWeeks?: number | null;
  /** YYYY-MM-DD, bu gün dahil */
  endsOn?: string | null;
  maxRuns?: number | null;
}

export interface Recurrence {
  id: string;
  name: string;
  survey: { id: string; title: string };
  owner: string;
  status: RecurrenceStatus;
  pauseReason: PauseReason | null;
  cadence: Cadence;
  everyWeeks: number | null;
  startOn: string;
  /** HH:MM (İstanbul) */
  sendTime: string;
  openDays: number;
  endsOn: string | null;
  maxRuns: number | null;
  /** kullanılan dönem (açılan + atlanan) */
  runsDone: number;
  nextRunAt: string | null;
  /** son atlanan dönemin sebebi (ör. AUDIENCE_BELOW_THRESHOLD, missed) */
  lastError: string | null;
  lastRunAt: string | null;
  privacy: 'named' | 'anonymous';
  waveCount: number;
  createdAt: string;
}

export interface RecurrenceDetail extends Recurrence {
  waves: {
    id: string;
    name: string;
    periodNo: number;
    status: string;
    startAt: string | null;
    endAt: string | null;
    recipients: number;
  }[];
}

export const recurrencesApi = {
  list: () => apiFetch<Recurrence[]>('/recurrences'),
  get: (id: string) => apiFetch<RecurrenceDetail>(`/recurrences/${id}`),
  pause: (id: string) => apiFetch<RecurrenceDetail>(`/recurrences/${id}/pause`, { method: 'POST' }),
  /** Kaçan dönemler topluca açılmaz: sıradaki gelecekteki ilk dönem */
  resume: (id: string) => apiFetch<RecurrenceDetail>(`/recurrences/${id}/resume`, { method: 'POST' }),
  end: (id: string) => apiFetch<RecurrenceDetail>(`/recurrences/${id}/end`, { method: 'POST' }),
  /** Tanımda değişebilen tek ayar: bitiş (tarih ya da dönem sayısı) */
  setEnd: (id: string, body: { endsOn: string | null; maxRuns: number | null }) =>
    apiFetch<RecurrenceDetail>(`/recurrences/${id}/end`, { method: 'PUT', body }),
};
