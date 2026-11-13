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
  // Faz 5 için sunucu kataloğunda tanımlı hassas izinler (uçları sonra gelecek)
  | 'report.respondentList' | 'report.questionRespondents' | 'report.revealIdentity'
  | 'people.manage' | 'people.import' | 'people.revealPhone' | 'groups.manage'
  | 'units.manage'
  | 'units.import'
  | 'messageTemplates.manage';

/** Oturumdaki kişi (auth.me) */
export interface Me {
  id: string;
  name: string;
  packageName: string | null; // yetki paketi adı (yoksa yönetim yetkisi yok)
  isAdmin: boolean;
  permissions: Permission[];
  pendingCount: number; // menüdeki "Bekleyen Anketlerim" rozeti
  totpEnabled: boolean; // iki adımlı doğrulama kurulu mu
  mustChangePassword: boolean; // geçici parola: önce parola değiştirilir
  totpRequired: boolean; // hassas izni var ama 2FA kurulu değil: kurulum zorunlu
  needsTotp: boolean; // giriş yarım: kod bekleniyor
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

/** Girişin sonucu: ekran buna göre yönlendirir. */
export interface LoginResult {
  mustChangePassword: boolean;
  needsTotp: boolean;
}

/** Girişin ikinci adımının sonucu. */
export interface TotpVerifyResult {
  usedRecoveryCode: boolean;
  remainingRecoveryCodes: number;
}

/** 2FA kurulumu: QR görüntüsü sunucuda üretilir, elle girmek için secret da gelir. */
export interface TotpSetup {
  qrDataUrl: string;
  secret: string;
}

export const authApi = {
  me: () => apiFetch<Me>('/me'),
  logout: () => apiFetch<void>('/auth/logout', { method: 'POST' }),

  /** E-posta + parola. Başarılıysa oturum çerezi yazılır. */
  login: (email: string, password: string) =>
    apiFetch<LoginResult>('/auth/login', { method: 'POST', body: { email, password } }),

  /** Parola değiştirme (geçici parola akışı da bunu kullanır). */
  changePassword: (currentPassword: string, newPassword: string) =>
    apiFetch<void>('/auth/password', { method: 'POST', body: { currentPassword, newPassword } }),

  /** Girişin ikinci adımı: 6 haneli kod veya kurtarma kodu. */
  totpVerify: (code: string) =>
    apiFetch<TotpVerifyResult>('/auth/totp', { method: 'POST', body: { code } }),

  /** 2FA kurulumunu başlatır (henüz onaylanmaz). */
  totpSetup: () => apiFetch<TotpSetup>('/auth/totp/setup', { method: 'POST' }),

  /** Kurulumu onaylar; kurtarma kodları yalnız bu yanıtta gelir. */
  totpConfirm: (code: string) =>
    apiFetch<{ recoveryCodes: string[] }>('/auth/totp/confirm', { method: 'POST', body: { code } }),

  /**
   * 2FA'yı kaldırır (hassas izni olan kullanıcıda sunucu reddeder).
   * Son 5 dakikada kod doğrulanmamışsa 403 STEPUP_REQUIRED döner: StepUpDialog açılıp
   * doğrulamadan sonra bu çağrı yeniden yapılır.
   */
  totpRemove: () => apiFetch<void>('/auth/totp', { method: 'DELETE' }),

  /** Hassas işlem öncesi yeniden doğrulama; gerekçe denetim kaydına yazılır. */
  stepUp: (code: string, reason?: string) =>
    apiFetch<void>('/auth/totp/stepup', { method: 'POST', body: reason ? { code, reason } : { code } }),

  // --- Davet / parola sıfırlama (oturum gerektirmez) ---

  /** Bağlantı geçerli mi, kime ait. */
  inspectPasswordToken: (token: string) =>
    apiFetch<PasswordTokenInfo>(`/auth/password-token/${encodeURIComponent(token)}`),

  /** Bağlantıyla parola kurar (ilk parola veya sıfırlama). */
  setPasswordWithToken: (token: string, password: string) =>
    apiFetch<void>(`/auth/password-token/${encodeURIComponent(token)}`, {
      method: 'POST',
      body: { password },
    }),

  /** Parolamı unuttum. Hesap olsa da olmasa da başarılı döner (hesap var mı sızmasın). */
  forgotPassword: (email: string) =>
    apiFetch<void>('/auth/forgot-password', { method: 'POST', body: { email } }),
};

/** Davet/sıfırlama bağlantısının sahibi. */
export interface PasswordTokenInfo {
  name: string;
  email: string | null;
  /** invite: ilk parola · reset: parolamı unuttum */
  purpose: 'invite' | 'reset';
}

/** Yeni kullanıcı daveti. Parola alanı YOK: parolayı kullanıcı kendi kurar. */
export const usersApi = {
  invite: (name: string, email: string) =>
    apiFetch<InviteResult>('/users/invite', { method: 'POST', body: { name, email } }),
  reinvite: (userId: string) =>
    apiFetch<InviteResult>(`/users/${userId}/invite`, { method: 'POST' }),
};

export interface InviteResult {
  userId: string;
  /** Kullanıcıya iletilecek bağlantı. SMTP bağlanınca e-postayla da gidecek. */
  link: string;
  expiresAt: string;
}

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
