// Sunucudan gelen hata kodunu ekranda gösterilecek Türkçe metne çevirir.
// Kodlar backend'deki src/common/http/api-error.ts ile birebir aynı.
import { ApiError } from '@anket/api';
import type { TFunction } from '@anket/i18n';

/** Çeviri anahtarı olan kodlar (panel.json → auth.errors). */
const BILINEN = new Set([
  'INVALID_CREDENTIALS',
  'ACCOUNT_LOCKED',
  'ACCOUNT_DISABLED',
  'RATE_LIMITED',
  'WEAK_PASSWORD',
  'TOTP_INVALID',
  'TOTP_NOT_STARTED',
  'TOTP_NOT_ENABLED',
  'TOTP_ALREADY_ENABLED',
  'TOTP_REQUIRED',
  'TOTP_REQUIRED_BY_PERMISSION',
  'TOTP_PENDING',
  'STEPUP_REQUIRED',
  'PASSWORD_CHANGE_REQUIRED',
  'VALIDATION_FAILED',
  'NETWORK_ERROR',
  'SERVER_ERROR',
]);

/**
 * Hatayı okunur bir cümleye çevirir.
 * Kilit hatasında bekleme süresi, hız sınırında kalan saniye metne katılır.
 */
export function authErrorText(err: unknown, t: TFunction): string {
  if (!(err instanceof ApiError)) return t('auth.errors.unknown');

  if (err.code === 'ACCOUNT_LOCKED') {
    return t('auth.errors.ACCOUNT_LOCKED', { minutes: kalanDakika(err.fields?.until) });
  }
  if (err.code === 'RATE_LIMITED') {
    return t('auth.errors.RATE_LIMITED', { minutes: Math.ceil(Number(err.fields?.retryAfter ?? 60) / 60) });
  }
  if (BILINEN.has(err.code)) return t(`auth.errors.${err.code}`);
  return t('auth.errors.unknown');
}

/** Kilidin bitişine kalan dakika (en az 1). */
function kalanDakika(until?: string): number {
  if (!until) return 15;
  const kalanMs = new Date(until).getTime() - Date.now();
  return Math.max(1, Math.ceil(kalanMs / 60000));
}

/** Alan bazlı hata var mı (VALIDATION_FAILED → { email: 'INVALID' }). */
export function fieldError(err: unknown, alan: string): boolean {
  return err instanceof ApiError && err.fields?.[alan] != null;
}
