import { ApiError } from '@anket/api';
import type { TFunction } from '@anket/i18n';

/** Paylaşım uçları hız sınırına takıldığında kullanıcıya bekleme mesajı üretir (OTP_LOCKED hariç). */
export function publicRateLimitMessage(ex: unknown, t: TFunction): string | null {
  if (!(ex instanceof ApiError) || ex.code !== 'RATE_LIMITED') return null;
  const raw = Number(ex.fields?.retryAfter);
  if (Number.isFinite(raw) && raw > 0) {
    return t('auth.errors.RATE_LIMITED', { minutes: Math.max(1, Math.ceil(raw / 60)) });
  }
  return 'Çok fazla deneme yapıldı. Lütfen biraz bekleyip tekrar deneyin.';
}

export function publicOtpRequestErrorMessage(ex: unknown, t: TFunction): string {
  if (ex instanceof ApiError && ex.code === 'OTP_SEND_IN_PROGRESS') {
    return 'Doğrulama kodu gönderiliyor. Biraz sonra tekrar deneyin.';
  }
  return publicRateLimitMessage(ex, t) ?? 'Doğrulama kodu gönderilemedi. Lütfen tekrar deneyin.';
}

/** OTP doğrulama hatasını öncelik sırasıyla (OTP_EXPIRED / OTP_LOCKED > RATE_LIMITED > hatalı kod) metne çevirir. */
export function publicOtpVerifyErrorMessage(ex: unknown, t: TFunction): string {
  const code = ex instanceof ApiError ? ex.code : '';
  if (code === 'OTP_EXPIRED') return 'Doğrulama kodunun süresi doldu. Yeni kod isteyin.';
  if (code === 'OTP_LOCKED') return 'Çok fazla hatalı deneme yapıldı. Yeni kod isteyin.';
  const rateLimit = publicRateLimitMessage(ex, t);
  if (rateLimit) return rateLimit;
  return 'Doğrulama kodu hatalı.';
}
