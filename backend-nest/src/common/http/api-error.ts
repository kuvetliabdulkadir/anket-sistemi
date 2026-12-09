// Sözleşmedeki hata biçimi: { code, fields? } (frontend/packages/api/src/types.ts → ApiErrorBody).
// Ekranlar bu kodu Türkçe metne çevirir, bu yüzden kod adları koddan sabit gelir.
import { HttpException, HttpStatus } from '@nestjs/common';

/** Alan bazlı hatalar: { email: 'REQUIRED' } gibi. */
export type ErrorFields = Record<string, string>;

export class ApiError extends HttpException {
  constructor(status: HttpStatus, code: string, fields?: ErrorFields) {
    super(fields ? { code, fields } : { code }, status);
  }

  /** Sözleşmedeki kod (VALIDATION, FORBIDDEN…); günlüğe yazmak için. */
  get code(): string {
    return (this.getResponse() as { code: string }).code;
  }
}

// Sık kullanılan hatalar. Yeni kod eklenince frontend'deki metin eşlemesi de güncellenir.
export const errors = {
  /** E-posta veya parola yanlış. Hangisi olduğu kasten söylenmez. */
  invalidCredentials: () => new ApiError(HttpStatus.UNAUTHORIZED, 'INVALID_CREDENTIALS'),

  /** Çok hatalı deneme sonrası geçici kilit. `until` = kilidin bittiği an (ISO). */
  accountLocked: (until: Date) =>
    new ApiError(HttpStatus.FORBIDDEN, 'ACCOUNT_LOCKED', { until: until.toISOString() }),

  /** Oturum yok, süresi geçmiş veya kapatılmış. */
  unauthenticated: () => new ApiError(HttpStatus.UNAUTHORIZED, 'UNAUTHENTICATED'),

  /** Parola doğru ama TOTP kodu bekleniyor: giriş henüz tamamlanmadı. */
  totpPending: () => new ApiError(HttpStatus.FORBIDDEN, 'TOTP_PENDING'),

  /** Geçici parolayla girildi: parola değiştirilmeden başka iş yapılamaz. */
  passwordChangeRequired: () =>
    new ApiError(HttpStatus.FORBIDDEN, 'PASSWORD_CHANGE_REQUIRED'),

  /** Kullanıcı pasife alınmış. */
  accountDisabled: () => new ApiError(HttpStatus.FORBIDDEN, 'ACCOUNT_DISABLED'),

  /** Yeni parola kurallara uymuyor. */
  weakPassword: () => new ApiError(HttpStatus.BAD_REQUEST, 'WEAK_PASSWORD', { password: 'WEAK' }),
};
