import { describe, expect, it } from 'vitest';
import { ApiError } from '@anket/api';
import type { TFunction } from '@anket/i18n';
import { publicOtpRequestErrorMessage, publicOtpVerifyErrorMessage, publicRateLimitMessage } from './publicActionErrors';

const fakeT = ((key: string, opts?: Record<string, unknown>) =>
  `${key}:${String(opts?.minutes ?? '')}`) as unknown as TFunction;

describe('publicActionErrors', () => {
  it('posta gönderimi sürüyorsa gönderildiğini söylemeden bekleme mesajını döner', () => {
    expect(publicOtpRequestErrorMessage(new ApiError(409, 'OTP_SEND_IN_PROGRESS'), fakeT)).toBe(
      'Doğrulama kodu gönderiliyor. Biraz sonra tekrar deneyin.',
    );
    expect(publicOtpRequestErrorMessage(new ApiError(500, 'SERVER_ERROR'), fakeT)).toBe(
      'Doğrulama kodu gönderilemedi. Lütfen tekrar deneyin.',
    );
  });

  it('OTP_LOCKED (429) için hız sınırı yerine yeni kod isteme mesajını döner', () => {
    const err = new ApiError(429, 'OTP_LOCKED');
    expect(publicRateLimitMessage(err, fakeT)).toBeNull();
    expect(publicOtpVerifyErrorMessage(err, fakeT)).toBe('Çok fazla hatalı deneme yapıldı. Yeni kod isteyin.');
  });

  it('RATE_LIMITED (429) için retryAfter varsa dakika hesabıyla çeviri mesajını döner', () => {
    const err = new ApiError(429, 'RATE_LIMITED', { retryAfter: '125' });
    expect(publicOtpVerifyErrorMessage(err, fakeT)).toBe('auth.errors.RATE_LIMITED:3');
  });

  it('RATE_LIMITED (429) retryAfter olmadan genel bekleme mesajını döner', () => {
    const err = new ApiError(429, 'RATE_LIMITED');
    expect(publicOtpVerifyErrorMessage(err, fakeT)).toBe('Çok fazla deneme yapıldı. Lütfen biraz bekleyip tekrar deneyin.');
  });

  it('OTP_EXPIRED ve geçersiz kod mesajlarını ayırt eder', () => {
    expect(publicOtpVerifyErrorMessage(new ApiError(400, 'OTP_EXPIRED'), fakeT)).toBe(
      'Doğrulama kodunun süresi doldu. Yeni kod isteyin.',
    );
    expect(publicOtpVerifyErrorMessage(new ApiError(400, 'INVALID_OTP'), fakeT)).toBe('Doğrulama kodu hatalı.');
  });
});
