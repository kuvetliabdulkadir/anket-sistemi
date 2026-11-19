// Step-up doğrulama: hassas bir veriyi açmadan hemen önce kullanıcıdan TOTP kodu istenir.
//
// Neden ayrı bir kontrol: oturum 8 saat açık duruyor. Bilgisayarı başında bırakan birinin
// oturumuyla telefon numarası açılmasın diye, hassas işlemde "şu an gerçekten sen misin"
// sorusu tekrar sorulur.
//
// Akış:
//   1. İşaretli uca istek gelir, son doğrulama 5 dakikadan eskiyse 403 STEPUP_REQUIRED.
//   2. Ekran kod sorar, POST /api/auth/totp/stepup ile gönderir (stepup_at tazelenir).
//   3. Ekran işlemi yeniden dener, bu kez geçer.
import {
  CanActivate,
  HttpStatus,
  Injectable,
  SetMetadata,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ApiError } from '../../../common/http/api-error.js';
import { totpZorunluMu } from '../../../common/security/totp-enforce.js';
import type { RequestWithUser } from './session.guard.js';

const REQUIRE_STEPUP = 'requireStepUp';

/** Bu uç, son 5 dakikada yapılmış bir TOTP doğrulaması ister. */
export const RequireStepUp = () => SetMetadata(REQUIRE_STEPUP, true);

/**
 * Doğrulamanın geçerlilik süresi. 5 dakika: kullanıcı bir hassas işlem sırasında
 * birkaç kayda bakabilsin ama süre açık kalmasın.
 */
export const STEPUP_PENCERE_MS = 5 * 60 * 1000;

@Injectable()
export class StepUpGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const gerekli = this.reflector.getAllAndOverride<boolean>(REQUIRE_STEPUP, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (!gerekli) return true;
    // 2FA kapalıysa (TOTP_ENFORCE=false) kod sorulmaz.
    if (!totpZorunluMu()) return true;

    const req = ctx.switchToHttp().getRequest<RequestWithUser>();
    const user = req.user;
    // SessionGuard'ın önce çalışması gerekir; çalışmadıysa bu bir programlama hatasıdır.
    if (!user) throw new Error('StepUpGuard için SessionGuard önce çalışmalı');

    // TOTP kurulu değilse step-up yapılamaz: kullanıcı kodu nereden alacak?
    // Bu uçlar hassas izin gerektirdiği için zaten TOTP zorunlu (permission.guard).
    if (!user.totpConfirmed) {
      throw new ApiError(HttpStatus.FORBIDDEN, 'TOTP_REQUIRED');
    }

    const gecerliMi =
      user.stepupAt != null && Date.now() - user.stepupAt.getTime() < STEPUP_PENCERE_MS;

    if (!gecerliMi) {
      throw new ApiError(HttpStatus.FORBIDDEN, 'STEPUP_REQUIRED', {
        // Ekran "kod 5 dakika geçerli" diyebilsin.
        windowSeconds: String(STEPUP_PENCERE_MS / 1000),
      });
    }

    return true;
  }
}
