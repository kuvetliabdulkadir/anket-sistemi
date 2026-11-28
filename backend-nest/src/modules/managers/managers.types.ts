// Yöneticiler ve yetkiler uçlarının yanıt tipleri.
// Karşılığı frontend/packages/api/src/managers.ts — alan adları birebir aynı olmalı.

/** Rol paketi (şemada iam.roles). */
export interface RolePackage {
  id: string;
  name: string;
  description: string;
  /** Hazır paket: düzenlenemez, yalnız kopyalanabilir (şemada is_system). */
  builtIn: boolean;
  permissions: string[];
  /** Bu paketi kullanan yönetici sayısı. */
  userCount: number;
}

/** Yöneticinin durumu: pending = davet edildi, bağlantıyı henüz kullanmadı. */
export type ManagerStatus = 'active' | 'pending' | 'inactive';

/** Listedeki satır. */
export interface ManagerListItem {
  id: string;
  name: string;
  email: string;
  parentId: string | null;
  parentName: string | null;
  isAdmin: boolean;
  packageId: string | null;
  packageName: string | null;
  /** "Üretim +2"; first null = tüm şirket. */
  scopeSummary: { first: string | null; more: number };
  status: ManagerStatus;
  lastLoginAt: string | null;
  /** Aynı anda düzenleme kontrolü (satır sürümü). */
  version: number;
}

/**
 * Davet kuyruğu satırı.
 *
 * SÖZLEŞMEDEN SAPMA (onaylandı 2026-11-13): portal kaldırıldığı için PendingUser'ın
 * portal alanları (portalSub, portalTitle, portalUnit, firstLoginAt) yerine davetin
 * kendisi veriliyor.
 */
export interface PendingUser {
  id: string;
  name: string;
  email: string;
  invitedAt: string | null;
  expiresAt: string | null;
  invitedBy: string | null;
  /** Bağlantının süresi doldu: ekran "daveti yenile" demeli. */
  expired: boolean;
}

/** Üst yöneticinin sınırları; null = o boyutta sınır yok. */
export interface ParentLimit {
  permissions: string[] | null;
  unitIds: string[] | null;
  types: string[] | null;
}

/** Kapsam önizlemesi: seçilen kapsamda kaç aktif kişi var. */
export interface ScopePreview {
  total: number;
  byType: Record<string, number>;
}

/** Kişinin panelde yaptığı işlem (yalnız üst veri, içerik yok). */
export interface ActivityRow {
  at: string;
  action: string;
  target: string;
}

/** Yönetici kartı. */
export interface ManagerDetail extends ManagerListItem {
  /** Pakete ek verilen izinler. */
  extra: string[];
  /** Paketten bu kullanıcı için çıkarılan izinler. */
  removed: string[];
  /** Hassas iznin bitiş günü; null = süresiz. */
  sensitiveUntil: Record<string, string | null>;
  scope: { unitIds: string[]; types: string[] };
  parentLimit: ParentLimit;
  children: { id: string; name: string; status: ManagerStatus }[];
  /** Faz 1'de anket modülü yok: sıfır gelir. */
  surveys: { total: number; active: number };
  /** Anket devri Faz 2'de: şimdilik boş. */
  transfers: { at: string; from: string; to: string; count: number }[];
  /** 2FA kurulu mu: süper yönetici sıfırlayabilsin (telefon kayboldu). */
  totpEnabled: boolean;
  isSelf: boolean;
}
