// Oturum doğrulama. Çerezdeki oturum id'si iam.sessions'ta geçerli mi diye bakar ve
// kullanıcıyı isteğe yazar; sonraki katmanlar (controller, Adım 7'deki permission.guard)
// bunu kullanır.
//
// Geçici parolayla girenler (must_change_password) yalnız @AllowPasswordChange() işaretli
// uçlara girebilir; kural burada tek yerde durur.
import {
  CanActivate,
  Injectable,
  SetMetadata,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { bindTenant, runAsSystem } from '../../../db/tenant-context.js';
import type { Request } from 'express';
import { errors } from '../../../common/http/api-error.js';
import { AuthRepository, type SessionUser } from '../repositories/auth.repository.js';
import type { EtkinYetki } from '../services/permissions.service.js';
import { SESSION_COOKIE } from '../lib/cookie.js';

/** Geçici parolalı kullanıcının da girebileceği uçlar (çıkış, parola değiştirme, /me). */
export const ALLOW_PASSWORD_CHANGE = 'allowPasswordChange';
export const AllowPasswordChange = () => SetMetadata(ALLOW_PASSWORD_CHANGE, true);

/**
 * "TOTP bekliyor" durumundaki oturumun girebileceği uçlar: kod doğrulama, çıkış ve /me.
 * Başka her yerde 403 TOTP_PENDING döner — parola doğru olsa bile giriş tamamlanmamıştır.
 */
export const ALLOW_TOTP_PENDING = 'allowTotpPending';
export const AllowTotpPending = () => SetMetadata(ALLOW_TOTP_PENDING, true);

/** İstek nesnesine eklenen kullanıcı ve (PermissionGuard çalıştıysa) etkin yetkisi. */
export interface RequestWithUser extends Request {
  user?: SessionUser;
  yetki?: EtkinYetki;
}

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly repo: AuthRepository,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<RequestWithUser>();

    const sessionId = req.cookies?.[SESSION_COOKIE] as string | undefined;
    if (!sessionId) throw errors.unauthenticated();

    // Oturum kurum bilinmeden bulunur; kapsam ardından bu kuruma daraltılır.
    const kullanici = await runAsSystem(() => this.repo.touchSession(sessionId));
    if (!kullanici) throw errors.unauthenticated();

    bindTenant(kullanici.tenantId);
    req.user = kullanici;

    // Giriş yarım: parola doğru ama TOTP kodu girilmemiş.
    if (kullanici.totpPending) {
      const izinli = this.reflector.getAllAndOverride<boolean>(ALLOW_TOTP_PENDING, [
        ctx.getHandler(),
        ctx.getClass(),
      ]);
      if (!izinli) throw errors.totpPending();
    }

    // Geçici parola: başka hiçbir uç açılmaz.
    if (kullanici.mustChangePassword) {
      const izinli = this.reflector.getAllAndOverride<boolean>(ALLOW_PASSWORD_CHANGE, [
        ctx.getHandler(),
        ctx.getClass(),
      ]);
      if (!izinli) throw errors.passwordChangeRequired();
    }

    return true;
  }
}
