// Gönderim sihirbazının hata kodları ve anket ayarı okuyucusu.
// WizardService, WizardTestService ve WizardDraftService ortak kullanır.
import { HttpStatus } from '@nestjs/common';
import { ApiError } from '../../../common/http/api-error.js';
import type { AnketSatiri } from '../repositories/waves.repository.js';

export const hatalar = {
  surveyNotFound: () => new ApiError(HttpStatus.NOT_FOUND, 'SURVEY_NOT_FOUND'),
  notPublished: () => new ApiError(HttpStatus.CONFLICT, 'SURVEY_NOT_PUBLISHED'),
  forbidden: () => new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN'),
  validation: (f: Record<string, string>) =>
    new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', f),
  belowThreshold: (min: number) =>
    new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'AUDIENCE_BELOW_THRESHOLD', {
      min: String(min),
    }),
  empty: () => new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'AUDIENCE_EMPTY'),
  waveNotFound: () => new ApiError(HttpStatus.NOT_FOUND, 'WAVE_NOT_FOUND'),
  keyRequired: () =>
    new ApiError(HttpStatus.BAD_REQUEST, 'IDEMPOTENCY_KEY_REQUIRED'),
  rateLimited: () =>
    new ApiError(HttpStatus.TOO_MANY_REQUESTS, 'RATE_LIMITED', {
      minutes: '60',
    }),
  smsFailed: (reason: string) =>
    new ApiError(HttpStatus.BAD_GATEWAY, 'SMS_FAILED', { reason }),
};

/** Anketin ayarları (doc.settings); yoksa boş nesne. */
export const ayar = (a: AnketSatiri) => a.doc?.settings ?? {};
