// Step-up guard testleri. Veritabanı ve HTTP gerekmez.
import { describe, expect, it } from 'vitest';
import type { SessionUser } from '../repositories/auth.repository.js';
import { STEPUP_PENCERE_MS, StepUpGuard } from './stepup.guard.js';

const reflector = (gerekli: boolean | undefined) =>
  ({ getAllAndOverride: () => gerekli }) as unknown as import('@nestjs/core').Reflector;

const kullanici = (ekler: Partial<SessionUser> = {}): SessionUser => ({
  sessionId: 's1',
  userId: '5',
  tenantId: '1',
  name: 'Test',
  email: 'test@ornek.com',
  isSuperAdmin: false,
  mustChangePassword: false,
  stepupAt: null,
  codeStepupAt: null,
  totpConfirmed: true,
  totpPending: false,
  ...ekler,
});

const ctx = (user: SessionUser | undefined) =>
  ({
    switchToHttp: () => ({ getRequest: () => (user ? { user } : {}) }),
    getHandler: () => undefined,
    getClass: () => undefined,
  }) as unknown as import('@nestjs/common').ExecutionContext;

/** `ms` milisaniye önce yapılmış doğrulama. */
const oncekiDogrulama = (ms: number) => new Date(Date.now() - ms);

describe('step-up guard', () => {
  it('işaretsiz uçta serbest geçer', () => {
    const g = new StepUpGuard(reflector(undefined));
    expect(g.canActivate(ctx(kullanici({ stepupAt: null })))).toBe(true);
  });

  it('yeni doğrulama varsa geçer', () => {
    const g = new StepUpGuard(reflector(true));
    expect(g.canActivate(ctx(kullanici({ stepupAt: oncekiDogrulama(1000) })))).toBe(true);
  });

  it('hiç doğrulama yoksa STEPUP_REQUIRED', () => {
    const g = new StepUpGuard(reflector(true));
    expect(() => g.canActivate(ctx(kullanici({ stepupAt: null })))).toThrowError(
      expect.objectContaining({ response: { code: 'STEPUP_REQUIRED', fields: { windowSeconds: '300' } } }),
    );
  });

  it('5 dakikadan eski doğrulama geçmez', () => {
    const g = new StepUpGuard(reflector(true));
    expect(() =>
      g.canActivate(ctx(kullanici({ stepupAt: oncekiDogrulama(STEPUP_PENCERE_MS + 1000) }))),
    ).toThrowError(expect.objectContaining({ response: { code: 'STEPUP_REQUIRED', fields: { windowSeconds: '300' } } }));
  });

  // Pencerenin hemen içi geçer, hemen dışı geçmez.
  it('pencere sınırı: 1 saniye içi geçer, 1 saniye dışı geçmez', () => {
    const g = new StepUpGuard(reflector(true));
    expect(g.canActivate(ctx(kullanici({ stepupAt: oncekiDogrulama(STEPUP_PENCERE_MS - 1000) })))).toBe(
      true,
    );
    expect(() =>
      g.canActivate(ctx(kullanici({ stepupAt: oncekiDogrulama(STEPUP_PENCERE_MS + 1) }))),
    ).toThrow();
  });

  // TOTP kurulu değilse kullanıcı kodu nereden alacak: ayrı ve daha anlaşılır hata.
  it('TOTP kurulu değilse TOTP_REQUIRED', () => {
    const g = new StepUpGuard(reflector(true));
    expect(() =>
      g.canActivate(ctx(kullanici({ totpConfirmed: false, stepupAt: oncekiDogrulama(1000) }))),
    ).toThrowError(expect.objectContaining({ response: { code: 'TOTP_REQUIRED' } }));
  });

  it('SessionGuard çalışmadıysa programlama hatası fırlatır', () => {
    const g = new StepUpGuard(reflector(true));
    expect(() => g.canActivate(ctx(undefined))).toThrow('SessionGuard');
  });
});
