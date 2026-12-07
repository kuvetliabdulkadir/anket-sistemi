// Panelin ortak API çağrıları: oturumdaki kişi, bildirimler.
import { apiFetch } from './client';

/**
 * Panel yetkileri (tasarım 7.8.3). Liste sunucudan da gelir (permissions.catalog);
 * menü ve butonlar bu kodlara göre gösterilir/gizlenir. Asıl kontrol sunucuda yapılır.
 */
export type Permission =
  | 'survey.create' | 'template.save' | 'survey.import'
  | 'dispatch.send' | 'automation.manage' | 'channel.sms' | 'channel.whatsapp' | 'channel.email'
  | 'dispatch.named' | 'customer.followup'
  | 'report.view' | 'report.export' | 'report.rawComments'
  // Faz 5 için sunucu kataloğunda tanımlı hassas izinler (uçları sonra gelecek)
  | 'report.respondentList' | 'report.questionRespondents' | 'report.revealIdentity'
  // Faz 6: aksiyon takibi
  | 'action.view' | 'action.manage'
  | 'people.manage' | 'people.import' | 'people.revealPhone' | 'groups.manage'
  | 'units.manage'
  | 'units.import'
  | 'messageTemplates.manage'
  | 'pageInfo.view';

/** Oturumdaki kişi (auth.me) */
export interface Me {
  id: string;
  name: string;
  packageName: string | null; // yetki paketi adı (yoksa yönetim yetkisi yok)
  isAdmin: boolean;
  permissions: Permission[];
  totpEnabled: boolean; // iki adımlı doğrulama kurulu mu
  mustChangePassword: boolean; // geçici parola: önce parola değiştirilir
  totpRequired: boolean; // hassas izni var ama 2FA kurulu değil: kurulum zorunlu
  needsTotp: boolean; // giriş yarım: kod bekleniyor
  recoveryCodesLeft?: number | null; // kalan kurtarma kodu; 2FA yoksa null (azalınca menü uyarır)
}

export interface Notification {
  id: string;
  // Gerçek sunucu: dispatch_done, results_open, action_assigned, action_overdue (göç 050), recurrence_skipped, recurrence_paused (göç 073).
  // export_ready / sms_low / pending_user yalnız sahte API'de kaldı.
  kind:
    | 'dispatch_done' | 'results_open' | 'action_assigned' | 'action_overdue'
    | 'recurrence_skipped' | 'recurrence_paused'
    | 'export_ready' | 'sms_low' | 'pending_user';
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
  /** Kendi telefonu (test SMS'i bu numaraya gider); boş → kaldır. Numara sunucuda şifreli. */
  setPhone: (phone: string | null) => apiFetch<{ phoneLast4: string | null }>('/me/phone', { method: 'PUT', body: { phone } }),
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

  /** Kurtarma kodlarını yeniler (eskiler geçersiz). Son 5 dk'da kod yoksa 403 STEPUP_REQUIRED. */
  totpRecoveryCodes: () =>
    apiFetch<{ recoveryCodes: string[] }>('/auth/totp/recovery-codes', { method: 'POST' }),

  /** Süper yönetici: başka bir yöneticinin 2FA'sını sıfırlar (telefon kayboldu). 403 STEPUP_REQUIRED olabilir. */
  totpReset: (userId: string) => apiFetch<void>(`/users/${userId}/totp/reset`, { method: 'POST' }),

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

export const notificationsApi = {
  list: () => apiFetch<Notification[]>('/notifications'),
  /** Tıklanan bildirim okundu */
  markRead: (id: string) => apiFetch<void>(`/notifications/${encodeURIComponent(id)}/read`, { method: 'POST' }),
  markAllRead: () => apiFetch<void>('/notifications/read-all', { method: 'POST' }),
};
