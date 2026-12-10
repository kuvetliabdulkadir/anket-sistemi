// İşlem Logları API'si (tasarım 7.10): değiştirilemez denetim kaydı. Düzenleme / silme ucu yoktur.
// Admin tüm kayıtları görür; diğer yöneticiler yalnız kendi işlemlerini ("Etkinliğim", mine=1).
// Kayıtta anket cevabı ve kişisel veri bulunmaz (telefon "•••• 1234"); anonim ankette kişi bazlı davet olayı yoktur.
import { apiFetch } from './client';

export type AuditCategory = 'login' | 'survey' | 'dispatch' | 'reportView' | 'export' | 'people' | 'permission' | 'setting' | 'sensitive';
export const AUDIT_CATEGORIES: AuditCategory[] = ['login', 'survey', 'dispatch', 'reportView', 'export', 'people', 'permission', 'setting', 'sensitive'];

export interface AuditRow {
  id: string;
  at: string;
  userId: string;
  userName: string;
  category: AuditCategory;
  action: string; // işlem kodu: arayüz admin:audit.action.<kod> ile çevirir
  target: string;
  result: 'ok' | 'denied';
  /** Yalnız admin görür; diğerlerinde sunucu göndermez */
  ip?: string;
  device?: string;
  hasDiff: boolean;
}

export interface AuditDetail extends AuditRow {
  /** Ayar ve yetki değişikliklerinde önce/sonra (field: alan kodu) */
  diff?: { field: string; before: string; after: string }[];
  meta?: Record<string, string>;
}

export interface AuditQuery {
  from?: string; // YYYY-AA-GG (dahil)
  to?: string; // YYYY-AA-GG (dahil)
  userId?: string;
  category?: AuditCategory;
  q?: string; // nesne araması
  result?: 'ok' | 'denied';
  mine?: boolean;
  page?: number;
}

export interface AuditList {
  items: AuditRow[];
  total: number;
  pageSize: number;
  /** Sonuç sınırı aşıldı: yalnız ilk "limit" kayıt gösterilir */
  truncated: boolean;
  limit: number;
  /** Saklama kuralına göre en eski tutulan gün; "from" bundan önceyse eski kısım silinmiştir */
  keptSince: string | null;
  showIp: boolean;
  /** Kullanıcı süzgeci için (yalnız admin) */
  users: { id: string; name: string }[];
}

const qs = (q: AuditQuery) => {
  const p = new URLSearchParams();
  Object.entries(q).forEach(([k, v]) => v !== undefined && v !== '' && v !== false && p.set(k, v === true ? '1' : String(v)));
  return p.toString();
};

export const auditApi = {
  list: (q: AuditQuery) => apiFetch<AuditList>(`/audit?${qs(q)}`),
  get: (id: string) => apiFetch<AuditDetail>(`/audit/${id}`),
  /** Süzgece uyan tüm kayıtlar (sınır kadar); bu işlemin kendisi de loglanır */
  export: (q: AuditQuery) => apiFetch<{ items: AuditDetail[] }>(`/audit/export?${qs(q)}`, { method: 'POST' }),
};
