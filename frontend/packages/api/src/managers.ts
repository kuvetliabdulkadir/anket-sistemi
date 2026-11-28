// Yöneticiler ve Yetkiler API'si — tasarım 7.8 (yalnız admin).
// Yetki listesi koda gömülü değil, sunucudan gelir (permissions.catalog); ekran yalnız kodları çevirir.
// Kurallar sunucuda: alt yöneticinin yetkisi ve kapsamı üst yöneticisini aşamaz, son admin pasife alınamaz,
// admin kendi admin yetkisini kaldıramaz, anketi olan yönetici devretmeden pasife alınamaz.
import { apiFetch } from './client';
import type { Permission } from './panel';

export type PermGroup = 'survey' | 'dispatch' | 'report' | 'action' | 'directory' | 'org' | 'settings';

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
  /** Rol kodları (PersonRole.code); bos = tum roller. */
  types: string[];
}

export interface ManagerListItem {
  id: string;
  name: string;
  email: string;
  parentId: string | null;
  parentName: string | null;
  isAdmin: boolean;
  packageId: string | null;
  packageName: string | null;
  scopeSummary: { first: string | null; more: number }; // "Üretim Tesisi +2"; first null = tüm şirket
  status: ManagerStatus;
  lastLoginAt: string | null;
  /** Aynı anda düzenleme kontrolü (satır sürümü). */
  version: number;
}

export interface ManagerQuery {
  q?: string;
  status?: ManagerStatus | 'all';
  packageId?: string;
  parentId?: string;
  /** 'off': 2FA kurmamış (Pano → Sistem kartından gelinir) */
  twoFactor?: 'off';
}

/**
 * Davet kuyruğu satırı: davet edildi, bağlantıyı henüz kullanmadı.
 *
 * Davetin kendisi veriliyor.
 */
export interface PendingUser {
  id: string;
  name: string;
  email: string;
  invitedAt: string | null;
  expiresAt: string | null;
  invitedBy: string | null;
  /** Bağlantının süresi doldu: "daveti yenile" gerekir. */
  expired: boolean;
}

/** Yeni yönetici yanıtı: kayıt + davet bağlantısı (SMTP bağlanana kadar panelde gösterilir). */
export interface CreatedManager {
  manager: ManagerDetail;
  link: string;
  expiresAt: string;
}

export interface ManagerDetail extends ManagerListItem {
  extra: Permission[]; // pakete ek
  removed: Permission[]; // paketten çıkarılan
  sensitiveUntil: Partial<Record<Permission, string | null>>; // hassas iznin bitiş günü (null = süresiz)
  scope: ManagerScope;
  /** Üst yöneticinin sınırları: bunların dışı seçilemez (üst yok/admin ise hepsi serbest) */
  parentLimit: { permissions: Permission[] | null; unitIds: string[] | null; types: string[] | null };
  children: { id: string; name: string; status: ManagerStatus }[];
  /** 2FA kurulu mu (süper yönetici sıfırlayabilir). Sahte API'de olmayabilir. */
  totpEnabled?: boolean;
  surveys: { total: number; active: number };
  transfers: { at: string; from: string; to: string; count: number }[];
  isSelf: boolean;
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

/**
 * Kapsam önizlemesi (POST /managers/scope-preview): seçili birim + kişi türü kümesinde
 * kaç kişi var. Adlandırılmış arayüz, sözleşme testi alanlarını okuyabilsin diye
 * (eskiden istemci imzasında satır içindeydi).
 */
export interface ScopePreview {
  total: number;
  /** Rol kodu -> kisi sayisi. Toplami `total` DEGILDIR: iki rollu kisi iki kez gecer. */
  byType: Record<string, number>;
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
  /** Yeni yönetici: parola alınmaz, e-postasına davet bağlantısı gider. */
  create: (body: { name: string; email: string }) => apiFetch<CreatedManager>('/managers', { method: 'POST', body }),
  /** Davet bekleyen kişide kaydetmek yetki vermektir; kişi parolasını kurunca aktif olur */
  update: (id: string, body: ManagerBody) => apiFetch<ManagerDetail>(`/managers/${id}`, { method: 'PUT', body }),
  reject: (id: string) => apiFetch<void>(`/managers/${id}/reject`, { method: 'POST' }),
  /** Son admin ve kullanıcının kendisi pasife alınamaz. Anketi varsa transferTo zorunlu (yoksa 409 HAS_SURVEYS) */
  deactivate: (id: string, transferTo?: string) => apiFetch<void>(`/managers/${id}/deactivate`, { method: 'POST', body: { transferTo } }),
  reactivate: (id: string) => apiFetch<void>(`/managers/${id}/reactivate`, { method: 'POST' }),
  /** Anketleri ve raporları yeni sahibe geçirir; loglanır, iki tarafa bildirim gider */
  transfer: (id: string, toId: string) => apiFetch<{ count: number }>(`/managers/${id}/transfer`, { method: 'POST', body: { toId } }),
  /** Devralabilecek yöneticiler (anket oluşturma yetkisi olanlar); kapsamı daha dar olan işaretli gelir */
  transferTargets: (id: string) => apiFetch<{ id: string; name: string; narrower: boolean }[]>(`/managers/${id}/transfer-targets`),
  /** Seçili kapsamda kaç kişiye gönderilebilir (canlı sayı) */
  /** Üst yönetici seçilince yeni sınırlar (yetki, birim, kişi türü; null = sınır yok) */
  parentLimit: (parentId: string) => apiFetch<ManagerDetail['parentLimit']>(`/managers/parent-limit/${parentId}`),
  scopePreview: (scope: ManagerScope) => apiFetch<ScopePreview>('/managers/scope-preview', { method: 'POST', body: scope }),
  activity: (id: string) => apiFetch<ActivityRow[]>(`/managers/${id}/activity`),
};

export const packagesApi = {
  list: () => apiFetch<RolePackage[]>('/role-packages'),
  create: (body: { name: string; description: string; permissions: Permission[] }) => apiFetch<RolePackage>('/role-packages', { method: 'POST', body }),
  /** Paket değişikliği onu kullanan herkese yansır */
  update: (id: string, body: { name: string; description: string; permissions: Permission[] }) => apiFetch<RolePackage>(`/role-packages/${id}`, { method: 'PUT', body }),
  duplicate: (id: string) => apiFetch<RolePackage>(`/role-packages/${id}/duplicate`, { method: 'POST' }),
};
