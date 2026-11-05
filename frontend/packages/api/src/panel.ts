// Panelin ortak API çağrıları: oturumdaki kişi, Bekleyen Anketlerim, bildirimler.
import { apiFetch } from './client';
import type { PrivacyMode } from './types';

/**
 * Panel yetkileri (tasarım 7.8.3). Liste sunucudan da gelir (permissions.catalog);
 * menü ve butonlar bu kodlara göre gösterilir/gizlenir. Asıl kontrol sunucuda yapılır.
 */
export type Permission =
  | 'survey.create' | 'template.save' | 'survey.import'
  | 'dispatch.send' | 'automation.manage' | 'channel.sms' | 'channel.portal' | 'channel.whatsapp'
  | 'dispatch.named' | 'customer.followup'
  | 'report.view' | 'report.export' | 'report.rawComments'
  | 'people.manage' | 'people.import' | 'people.revealPhone' | 'groups.manage'
  | 'units.manage'
  | 'messageTemplates.manage';

/** Oturumdaki kişi (auth.me) */
export interface Me {
  id: string;
  name: string;
  packageName: string | null; // yetki paketi adı (yoksa yönetim yetkisi yok)
  isAdmin: boolean;
  permissions: Permission[];
  pendingCount: number; // menüdeki "Bekleyen Anketlerim" rozeti
}

/** Bekleyen anket kartı (tasarım 8.3). Tamamlananlar ve zaman bilgisi gelmez. */
export interface PendingSurvey {
  inviteId: string; // opak davet kimliği
  title: string;
  description?: string;
  privacy: PrivacyMode;
  deadline: string;
  estimatedMinutes: number;
  inProgress: boolean; // yarım kaldı mı
}

export interface Notification {
  id: string;
  kind: 'dispatch_done' | 'results_open' | 'export_ready' | 'sms_low' | 'pending_user';
  text: string;
  createdAt: string;
  read: boolean;
  href?: string;
}

export const authApi = {
  me: () => apiFetch<Me>('/me'),
  logout: () => apiFetch<void>('/auth/logout', { method: 'POST' }),
};

export const meApi = {
  /** Oturumdaki çalışanın bekleyen davetleri */
  pendingSurveys: () => apiFetch<PendingSurvey[]>('/me/pending-surveys'),
  /** Doldurma için 60 sn'lik tek kullanımlık kod; tıklama saati loglanmaz */
  launchSurvey: (inviteId: string) =>
    apiFetch<{ code: string }>(`/me/pending-surveys/${inviteId}/launch`, { method: 'POST' }),
};

export const notificationsApi = {
  list: () => apiFetch<Notification[]>('/notifications'),
  markAllRead: () => apiFetch<void>('/notifications/read-all', { method: 'POST' }),
};

/** Yalnız tanıtım: rol değiştirici (portal olmadığı için) */
export type DemoRole = 'admin' | 'ik' | 'birim' | 'calisan';
export const demoApi = {
  setRole: (role: DemoRole) => apiFetch<void>('/demo/role', { method: 'POST', body: { role } }),
};
