// Aksiyon takibi (Faz 6): anket sonucuna göre iyileştirme işi, sorumlu, durum, notlar, takipçiler.
// Sunucu: backend-nest/src/modules/actions (6.2–6.4). Sahte karşılığı: mock/handlers/actions.ts.
import { apiFetch } from './client';

export type ActionState = 'planned' | 'in_progress' | 'blocked' | 'done' | 'cancelled';
export type ActionPriority = 'low' | 'medium' | 'high';

export interface ActionRef {
  id: string;
  name: string;
}

/** Puan: rapordaki karşılaştırma hesabıyla (eşik altı / kilitli → null). */
export interface ActionScore {
  metric: 'avg' | 'nps';
  score: number;
  n: number;
  waveId: string | null;
  at: string;
}

export interface ActionRow {
  id: string;
  title: string;
  state: ActionState;
  priority: ActionPriority;
  /** YYYY-MM-DD */
  dueOn: string | null;
  /** son tarihi geçmiş, tamamlanmamış, iptal edilmemiş (sunucu hesaplar, İstanbul günü) */
  overdue: boolean;
  owner: ActionRef;
  unit: ActionRef | null;
  survey: { id: string; title: string } | null;
  updatedAt: string;
}

export interface ActionUpdate {
  id: string;
  author: string;
  note: string | null;
  /** alan → [önce, sonra]; adlar okunur (sorumlu, birim). description: [null, null] = "değişti" */
  changes: Record<string, [unknown, unknown]> | null;
  at: string;
}

export interface ActionResponseScore {
  question: string;
  type: string;
  raw: number;
  max: number;
  reverse: boolean;
  score10: number;
}

export interface ActionResponseComment {
  question: string;
  text: string;
}

export interface ActionResponseSummary {
  respondentName: string;
  phone: string | null;
  email: string | null;
  contactConsent: 'yes' | 'no' | null;
  submittedAt: string;
  scores: ActionResponseScore[];
  comments: ActionResponseComment[];
}

export interface PublicActionData {
  id: string;
  title: string;
  description: string | null;
  state: ActionState;
  priority: ActionPriority;
  dueOn: string | null;
  overdue: boolean;
  ownerName: string;
  unitName: string | null;
  surveyTitle: string | null;
  waveName: string | null;
  questionText: string | null;
  baseline: ActionScore | null;
  responseSummary: ActionResponseSummary | null;
  createdAt: string;
  doneAt: string | null;
  updates: ActionUpdate[];
  canChangeState: boolean;
  canAddNote: boolean;
}

export type PublicActionOpenResult =
  | { status: 'ok'; action: PublicActionData }
  | { status: 'otp_required'; maskedEmail: string; actionTitle: string };

export interface ActionDetail extends ActionRow {
  description: string | null;
  wave: ActionRef | null;
  questionLineageId: string | null;
  questionText?: string | null;
  canViewReport?: boolean;
  responseSummary?: ActionResponseSummary | null;
  followUpWave: ActionRef | null;
  baseline: ActionScore | null;
  outcome: ActionScore | null;
  /** true: takip gönderimi bitti, sonuç sabit; false: ara sonuç */
  outcomeFinal: boolean;
  cancelReason: string | null;
  createdBy: string;
  createdAt: string;
  doneAt: string | null;
  followers: ActionRef[];
  updates: ActionUpdate[];
  /** ekranda hangi düğmeler açık (asıl denetim sunucuda) */
  can: { edit: boolean; changeState: boolean; cancel: boolean; comment: boolean };
}

export interface ActionList {
  items: ActionRow[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ActionFilter {
  state?: ActionState[];
  overdue?: boolean;
  /** 'me' = bana atanan */
  owner?: string;
  unit?: string;
  survey?: string;
  q?: string;
  page?: number;
}

export interface ActionBody {
  title: string;
  description?: string | null;
  ownerId: string;
  unitId?: string | null;
  priority: ActionPriority;
  dueOn?: string | null;
  followUpWaveId?: string | null;
  // yalnız oluştururken (rapordan açılınca dolu)
  surveyId?: string | null;
  waveId?: string | null;
  questionLineageId?: string | null;
  followerIds?: string[];
}

function sorgu(f: ActionFilter): string {
  const p = new URLSearchParams();
  if (f.state?.length) p.set('state', f.state.join(','));
  if (f.overdue) p.set('overdue', '1');
  if (f.owner) p.set('owner', f.owner);
  if (f.unit) p.set('unit', f.unit);
  if (f.survey) p.set('survey', f.survey);
  if (f.q?.trim()) p.set('q', f.q.trim());
  if (f.page && f.page > 1) p.set('page', String(f.page));
  const s = p.toString();
  return s ? `?${s}` : '';
}

export const actionsApi = {
  list: (f: ActionFilter = {}) => apiFetch<ActionList>(`/actions${sorgu(f)}`),
  get: (id: string) => apiFetch<ActionDetail>(`/actions/${id}`),
  /** Sorumlu / takipçi olabilecekler (birimi görebilen, aksiyon izni olan etkin kullanıcılar) */
  assignees: (unitId?: string | null) =>
    apiFetch<ActionRef[]>(`/actions/assignees${unitId ? `?unit=${unitId}` : ''}`),
  create: (body: ActionBody) => apiFetch<ActionDetail>('/actions', { method: 'POST', body }),
  update: (id: string, body: ActionBody) =>
    apiFetch<ActionDetail>(`/actions/${id}`, { method: 'PUT', body }),
  /** İptalde note (sebep) zorunlu */
  setState: (id: string, state: ActionState, note?: string) =>
    apiFetch<ActionDetail>(`/actions/${id}/state`, { method: 'POST', body: { state, note: note ?? null } }),
  addNote: (id: string, note: string) =>
    apiFetch<ActionDetail>(`/actions/${id}/notes`, { method: 'POST', body: { note } }),
  setFollowers: (id: string, userIds: string[]) =>
    apiFetch<ActionDetail>(`/actions/${id}/followers`, { method: 'PUT', body: { userIds } }),
};

export const publicActionsApi = {
  open: (token: string) => apiFetch<PublicActionOpenResult>(`/public/actions/${encodeURIComponent(token)}`),
  requestOtp: (token: string) =>
    apiFetch<{ ok: true; maskedEmail: string; cooldown?: boolean }>(
      `/public/actions/${encodeURIComponent(token)}/otp/request`,
      { method: 'POST' },
    ),
  verifyOtp: (token: string, code: string) =>
    apiFetch<{ status: 'ok'; action: PublicActionData }>(
      `/public/actions/${encodeURIComponent(token)}/otp/verify`,
      { method: 'POST', body: { code } },
    ),
  setState: (token: string, state: ActionState) =>
    apiFetch<PublicActionData>(`/public/actions/${encodeURIComponent(token)}/state`, {
      method: 'POST',
      body: { state },
    }),
  addNote: (token: string, note: string) =>
    apiFetch<PublicActionData>(`/public/actions/${encodeURIComponent(token)}/notes`, {
      method: 'POST',
      body: { note },
    }),
};
