// Yöneticiler ve Yetkiler API'si — tasarım 7.8 (yalnız admin).
// Yetki listesi koda gömülü değil, sunucudan gelir (permissions.catalog); ekran yalnız kodları çevirir.
// Kurallar sunucuda: alt yöneticinin yetkisi ve kapsamı üst yöneticisini aşamaz, son admin pasife alınamaz,
// admin kendi admin yetkisini kaldıramaz, anketi olan yönetici devretmeden pasife alınamaz.
import { apiFetch } from './client';
import type { PersonType } from './dispatchWizard';
import type { Permission } from './panel';

export type PermGroup = 'survey' | 'dispatch' | 'report' | 'directory' | 'org' | 'settings';

export interface PermissionCatalog {
  groups: { id: PermGroup; perms: { code: Permission; sensitive: boolean }[] }[];
}

export interface RolePackage {
  id: string;
  name: string;
  description: string;
  builtIn: boolean; // hazır paket: düzenlenemez, kopyalanabilir
  permissions: Permission[];
  userCount: number;
}

export type ManagerStatus = 'active' | 'pending' | 'inactive';

/** Gönderim kapsamı: seçili birimler (alt birimleri ayrıca seçili gelir) + kişi türleri */
export interface ManagerScope {
  unitIds: string[];
  types: PersonType[];
}

export interface ManagerListItem {
  id: string;
  name: string;
  email: string;
  portalSub: string;
  parentId: string | null;
  parentName: string | null;
  isAdmin: boolean;
  packageId: string | null;
  packageName: string | null;
  scopeSummary: { first: string | null; more: number }; // "Üretim Tesisi +2"; first null = tüm şirket
  status: ManagerStatus;
  lastLoginAt: string | null;
}

export interface ManagerQuery {
  q?: string;
  status?: ManagerStatus | 'all';
  packageId?: string;
  parentId?: string;
}

/** Portaldan ilk kez gelen kişi (HMAC paketinde gelirse unvan/birim) */
export interface PendingUser {
  id: string;
  name: string;
  portalSub: string;
  portalTitle: string | null;
  portalUnit: string | null;
  firstLoginAt: string | null; // null = önceden kayıt, henüz giriş yapmadı
}

export interface ManagerDetail extends ManagerListItem {
  extra: Permission[]; // pakete ek
  removed: Permission[]; // paketten çıkarılan
  sensitiveUntil: Partial<Record<Permission, string | null>>; // hassas iznin bitiş günü (null = süresiz)
  scope: ManagerScope;
  /** Üst yöneticinin sınırları: bunların dışı seçilemez (üst yok/admin ise hepsi serbest) */
  parentLimit: { permissions: Permission[] | null; unitIds: string[] | null; types: PersonType[] | null };
  children: { id: string; name: string; status: ManagerStatus }[];
  surveys: { total: number; active: number };
  transfers: { at: string; from: string; to: string; count: number }[];
  isSelf: boolean;
  version: number; // aynı anda düzenleme kontrolü
}

export interface ManagerBody {
  parentId: string | null;
  isAdmin: boolean;
  packageId: string | null;
  extra: Permission[];
  removed: Permission[];
  sensitiveUntil: Partial<Record<Permission, string | null>>;
  scope: ManagerScope;
  version: number;
}

export interface ActivityRow {
  at: string;
  action: string; // işlem kodu: arayüz admin:audit.action.<kod> ile çevirir (meta veri; içerik yok)
  target: string;
}

export const managersApi = {
  catalog: () => apiFetch<PermissionCatalog>('/permissions/catalog'),
  list: (q: ManagerQuery = {}) => {
    const p = new URLSearchParams();
    Object.entries(q).forEach(([k, v]) => { if (v) p.set(k, String(v)); });
    return apiFetch<{ items: ManagerListItem[]; pendingCount: number }>(`/managers?${p}`);
  },
  pending: () => apiFetch<PendingUser[]>('/managers/pending'),
  get: (id: string) => apiFetch<ManagerDetail>(`/managers/${id}`),
  /** Portalda henüz giriş yapmamış biri için önceden kayıt; detayına gidilip yetki verilir */
  create: (body: { name: string; email: string; portalSub: string }) => apiFetch<ManagerDetail>('/managers', { method: 'POST', body }),
  /** Onay bekleyen kişide kaydetmek aynı zamanda yetki vermektir (durum aktif olur) */
  update: (id: string, body: ManagerBody) => apiFetch<ManagerDetail>(`/managers/${id}`, { method: 'PUT', body }),
  reject: (id: string) => apiFetch<void>(`/managers/${id}/reject`, { method: 'POST' }),
  /** Anketi varsa transferTo zorunlu (409 HAS_SURVEYS); son admin / kendisi pasife alınamaz */
  deactivate: (id: string, transferTo?: string) => apiFetch<void>(`/managers/${id}/deactivate`, { method: 'POST', body: { transferTo } }),
  reactivate: (id: string) => apiFetch<void>(`/managers/${id}/reactivate`, { method: 'POST' }),
  /** Anketleri ve raporları yeni sahibe geçirir; loglanır, iki tarafa bildirim gider */
  transfer: (id: string, toId: string) => apiFetch<{ count: number }>(`/managers/${id}/transfer`, { method: 'POST', body: { toId } }),
  /** Devralabilecek yöneticiler (anket oluşturma yetkisi olanlar); kapsamı daha dar olan işaretli gelir */
  transferTargets: (id: string) => apiFetch<{ id: string; name: string; narrower: boolean }[]>(`/managers/${id}/transfer-targets`),
  /** Seçili kapsamda kaç kişiye gönderilebilir (canlı sayı) */
  /** Üst yönetici seçilince yeni sınırlar (yetki, birim, kişi türü; null = sınır yok) */
  parentLimit: (parentId: string) => apiFetch<ManagerDetail['parentLimit']>(`/managers/parent-limit/${parentId}`),
  scopePreview: (scope: ManagerScope) => apiFetch<{ total: number; byType: Record<PersonType, number> }>('/managers/scope-preview', { method: 'POST', body: scope }),
  activity: (id: string) => apiFetch<ActivityRow[]>(`/managers/${id}/activity`),
};

export const packagesApi = {
  list: () => apiFetch<RolePackage[]>('/role-packages'),
  create: (body: { name: string; description: string; permissions: Permission[] }) => apiFetch<RolePackage>('/role-packages', { method: 'POST', body }),
  /** Paket değişikliği onu kullanan herkese yansır */
  update: (id: string, body: { name: string; description: string; permissions: Permission[] }) => apiFetch<RolePackage>(`/role-packages/${id}`, { method: 'PUT', body }),
  duplicate: (id: string) => apiFetch<RolePackage>(`/role-packages/${id}/duplicate`, { method: 'POST' }),
};
