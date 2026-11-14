// Gruplar API'si — tasarım 7.6.3. Statik grup elle seçilen üyelerden, dinamik grup kuraldan oluşur
// (üyeler her kullanımda yeniden hesaplanır). Kapsam dışındaki üyeler görünmez, yalnız sayısı yazar.
import { apiFetch } from './client';
import type { PersonType } from './dispatchWizard';

export type GroupKind = 'static' | 'dynamic';

/** Dinamik grup koşulu; koşullar VE ile bağlanır */
export interface GroupRule {
  field: 'unit' | 'type' | 'source';
  op: 'under' | 'eq' | 'neq'; // under: birim ve altları
  value: string;
}

export interface GroupSummary {
  id: string;
  name: string;
  description: string;
  kind: GroupKind;
  members: number; // kapsamdaki aktif üye
  outOfScope: number; // kapsam dışı üye (yalnız sayı)
  createdBy: string;
  lastUsedAt: string | null;
  active: boolean;
}

export interface GroupMember {
  id: string;
  name: string;
  type: PersonType;
  unit: string;
}

export interface GroupDetail extends GroupSummary {
  rules: GroupRule[];
  memberRows: GroupMember[];
  usedIn: { id: string; name: string; startAt: string | null }[]; // yalnız kendi gönderimleri
  canEdit: boolean;
  /** Satır sürümü: düzenleme gövdesinde geri gönderilir, kayıt bu arada değiştiyse 409 GROUP_VERSION. */
  version: number;
}

export interface GroupBody {
  name: string;
  description: string;
  kind: GroupKind;
  rules: GroupRule[];
  memberIds: string[]; // statikte
  /** Yalnız düzenlemede: GroupDetail.version. Gönderilmezse eşzamanlı değişiklik denetlenmez. */
  version?: number;
}

export const groupsApi = {
  list: () => apiFetch<GroupSummary[]>('/groups'),
  get: (id: string) => apiFetch<GroupDetail>(`/groups/${id}`),
  create: (body: GroupBody) => apiFetch<GroupDetail>('/groups', { method: 'POST', body }),
  update: (id: string, body: GroupBody) => apiFetch<GroupDetail>(`/groups/${id}`, { method: 'PUT', body }),
  /** Kural önizlemesi: "Şu an 214 kişi". groupId, düzenlenen grubun kayıtlı
   *  koşullarının kapsam denetiminden muaf tutulması için gönderilir. */
  previewRule: (rules: GroupRule[], groupId?: string) => apiFetch<{ count: number; sample: GroupMember[] }>('/groups/preview', { method: 'POST', body: groupId ? { rules, groupId } : { rules } }),
  addMembers: (id: string, ids: string[]) => apiFetch<{ added: number }>(`/groups/${id}/members`, { method: 'POST', body: { ids } }),
  removeMembers: (id: string, ids: string[]) => apiFetch<void>(`/groups/${id}/members/remove`, { method: 'POST', body: { ids } }),
  setActive: (id: string, active: boolean) => apiFetch<void>(`/groups/${id}/${active ? 'activate' : 'deactivate'}`, { method: 'POST' }),
};
