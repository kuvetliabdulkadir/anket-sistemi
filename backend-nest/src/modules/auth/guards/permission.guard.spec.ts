// İzin guard'ı testleri. Veritabanı ve HTTP sunucusu gerekmez: PermissionsService ile
// Reflector taklit edilir, guard'ın kararı doğrudan ölçülür.
import { afterEach, describe, expect, it } from 'vitest';
import { PermissionGuard } from './permission.guard.js';
import type { PermissionsService } from '../services/permissions.service.js';
import { buildScope } from '../lib/scope.js';
import type { SessionUser } from '../repositories/auth.repository.js';

/** Guard'ın sorduğu izinleri (ve istenirse "yalnız süper yönetici" işaretini) döndüren taklit Reflector. */
const reflector = (codes: string[] | undefined, superAdmin = false) =>
  ({
    getAllAndOverride: (key: string) => (key === 'requiredSuperAdmin' ? superAdmin : codes),
  }) as unknown as import('@nestjs/core').Reflector;

/** Kullanıcının etkin izinlerini döndüren taklit servis. */
const perms = (permissions: string[]) =>
  ({
    forUser: async () => ({
      permissions,
      packageName: 'Test paketi',
      scope: buildScope([], false),
      sensitiveUntil: {},
    }),
  }) as unknown as PermissionsService;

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
  totpConfirmed: false,
  totpPending: false,
  ...ekler,
});

/** Guard'ın beklediği ExecutionContext'in gereken kadarı. */
const ctx = (user: SessionUser | undefined) => {
  const req: { user?: SessionUser; yetki?: unknown } = user ? { user } : {};
  return {
    nesne: req,
    ctx: {
      switchToHttp: () => ({ getRequest: () => req }),
      getHandler: () => undefined,
      getClass: () => undefined,
    } as unknown as import('@nestjs/common').ExecutionContext,
  };
};

describe('izin guard', () => {
  it('izin istenmeyen uçta serbest geçer', async () => {
    const guard = new PermissionGuard(perms([]), reflector(undefined));
    const { ctx: c } = ctx(kullanici());
    await expect(guard.canActivate(c)).resolves.toBe(true);
  });

  it('@RequireSuperAdmin: süper yönetici olmayan FORBIDDEN alır (izni olsa bile)', async () => {
    const guard = new PermissionGuard(perms(['report.view']), reflector(undefined, true));
    const { ctx: c } = ctx(kullanici());
    await expect(guard.canActivate(c)).rejects.toMatchObject({ response: { code: 'FORBIDDEN' } });
  });

  it('@RequireSuperAdmin: süper yönetici geçer', async () => {
    const guard = new PermissionGuard(perms([]), reflector(undefined, true));
    const { ctx: c } = ctx(kullanici({ isSuperAdmin: true, totpConfirmed: true }));
    await expect(guard.canActivate(c)).resolves.toBe(true);
  });

  it('@RequireSuperAdmin: 2FA kurmamış süper yönetici TOTP_REQUIRED alır', async () => {
    const guard = new PermissionGuard(perms([]), reflector(undefined, true));
    const { ctx: c } = ctx(kullanici({ isSuperAdmin: true, totpConfirmed: false }));
    await expect(guard.canActivate(c)).rejects.toThrow();
  });

  it('izni olan kullanıcı geçer', async () => {
    const guard = new PermissionGuard(perms(['report.view']), reflector(['report.view']));
    const { ctx: c } = ctx(kullanici());
    await expect(guard.canActivate(c)).resolves.toBe(true);
  });

  it('izni olmayan kullanıcı FORBIDDEN alır', async () => {
    const guard = new PermissionGuard(perms(['report.view']), reflector(['people.manage']));
    const { ctx: c } = ctx(kullanici());
    await expect(guard.canActivate(c)).rejects.toMatchObject({
      response: { code: 'FORBIDDEN', fields: { permission: 'people.manage' } },
    });
  });

  // Birden fazla izin verildiyse hepsi gerekir.
  it('istenen izinlerden biri eksikse geçemez', async () => {
    const guard = new PermissionGuard(
      perms(['report.view']),
      reflector(['report.view', 'report.export']),
    );
    const { ctx: c } = ctx(kullanici());
    await expect(guard.canActivate(c)).rejects.toMatchObject({
      response: { code: 'FORBIDDEN' },
    });
  });

  it('hassas izinde TOTP kurulu değilse TOTP_REQUIRED', async () => {
    const guard = new PermissionGuard(
      perms(['people.revealPhone']),
      reflector(['people.revealPhone']),
    );
    const { ctx: c } = ctx(kullanici({ totpConfirmed: false }));
    await expect(guard.canActivate(c)).rejects.toMatchObject({
      response: { code: 'TOTP_REQUIRED', fields: { permission: 'people.revealPhone' } },
    });
  });

  // 2FA kapalıyken (yalnız geliştirme).
  describe('TOTP_ENFORCE=false', () => {
    afterEach(() => {
      process.env.TOTP_ENFORCE = 'true';
    });

    it('hassas izin TOTP kurulu olmadan geçer', async () => {
      process.env.TOTP_ENFORCE = 'false';
      const guard = new PermissionGuard(
        perms(['people.revealPhone']),
        reflector(['people.revealPhone']),
      );
      const { ctx: c } = ctx(kullanici({ totpConfirmed: false }));
      await expect(guard.canActivate(c)).resolves.toBe(true);
    });

    it('izin yoksa yine 403: anahtar yalnız 2FA kuralını kapatır', async () => {
      process.env.TOTP_ENFORCE = 'false';
      const guard = new PermissionGuard(perms([]), reflector(['people.revealPhone']));
      const { ctx: c } = ctx(kullanici());
      await expect(guard.canActivate(c)).rejects.toMatchObject({
        response: { code: 'FORBIDDEN' },
      });
    });

    it('NODE_ENV=production iken anahtar etkisiz', async () => {
      process.env.TOTP_ENFORCE = 'false';
      const eski = process.env.NODE_ENV;
      process.env.NODE_ENV = 'production';
      try {
        const guard = new PermissionGuard(
          perms(['people.revealPhone']),
          reflector(['people.revealPhone']),
        );
        const { ctx: c } = ctx(kullanici({ totpConfirmed: false }));
        await expect(guard.canActivate(c)).rejects.toMatchObject({
          response: { code: 'TOTP_REQUIRED' },
        });
      } finally {
        process.env.NODE_ENV = eski;
      }
    });
  });

  it('hassas izinde TOTP kuruluysa geçer', async () => {
    const guard = new PermissionGuard(
      perms(['people.revealPhone']),
      reflector(['people.revealPhone']),
    );
    const { ctx: c } = ctx(kullanici({ totpConfirmed: true }));
    await expect(guard.canActivate(c)).resolves.toBe(true);
  });

  // Hassas olmayan izinde 2FA zorlanmamalı: kimseyi gereksiz yere uğraştırmayız.
  it('hassas olmayan izinde TOTP istenmez', async () => {
    const guard = new PermissionGuard(perms(['report.view']), reflector(['report.view']));
    const { ctx: c } = ctx(kullanici({ totpConfirmed: false }));
    await expect(guard.canActivate(c)).resolves.toBe(true);
  });

  it('izin yoksa hassaslık kontrolüne hiç gelinmez (FORBIDDEN önce)', async () => {
    const guard = new PermissionGuard(perms([]), reflector(['people.revealPhone']));
    const { ctx: c } = ctx(kullanici({ totpConfirmed: false }));
    await expect(guard.canActivate(c)).rejects.toMatchObject({
      response: { code: 'FORBIDDEN' },
    });
  });

  it('etkin yetki isteğe yazılır (sonraki katmanlar tekrar sorgulamasın)', async () => {
    const guard = new PermissionGuard(perms(['report.view']), reflector(['report.view']));
    const { ctx: c, nesne } = ctx(kullanici());
    await guard.canActivate(c);
    expect(nesne.yetki).toMatchObject({ permissions: ['report.view'] });
  });

  it('SessionGuard çalışmadıysa programlama hatası fırlatır', async () => {
    const guard = new PermissionGuard(perms([]), reflector(['report.view']));
    const { ctx: c } = ctx(undefined);
    await expect(guard.canActivate(c)).rejects.toThrow('SessionGuard');
  });
});
