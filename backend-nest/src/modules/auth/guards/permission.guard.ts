// İzin kontrolü. Controller'da @RequirePermission('report.view') yazılır; guard izni
// kullanıcının etkin izinleri arasında arar.
//
// İKİ AYRI KURAL:
//   1. İzin yok  → 403 FORBIDDEN
//   2. İzin hassas ve kullanıcının TOTP'si onaylı değil → 403 TOTP_REQUIRED
//
// İkinci kural burada duruyor çünkü "hassas izni olan 2FA kurmak zorunda" kuralının
// tek doğru yeri burası: hassas izni olmayan kimse zorlanmaz, hassas izni olan da
// 2FA kurmadan o izni kullanamaz. (Adım 8: kurulum uçları.)
import {
  CanActivate,
  HttpStatus,
  Injectable,
  SetMetadata,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ApiError } from '../../../common/http/api-error.js';
import { isSensitive } from '../../../common/security/permissions.js';
import { superTotpZorunluMu, totpZorunluMu } from '../../../common/security/totp-enforce.js';
import { PermissionsService } from '../services/permissions.service.js';
import type { RequestWithUser } from './session.guard.js';

const REQUIRED_PERMISSION = 'requiredPermission';
const REQUIRED_SUPER_ADMIN = 'requiredSuperAdmin';

/** Bu uç için gereken izin. Birden fazla verilirse biri yetmez — **hepsi** gerekir. */
export const RequirePermission = (...codes: string[]) => SetMetadata(REQUIRED_PERMISSION, codes);

/**
 * Bu uç yalnız süper yöneticiye açık (Ayarlar, Yöneticiler, yetki paketleri, kişi rolleri yazma).
 * 18 Kasım 2026'ya kadar aynı kontrol dört serviste elle `yetki()` olarak kopyaydı.
 */
export const RequireSuperAdmin = () => SetMetadata(REQUIRED_SUPER_ADMIN, true);

@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(
    private readonly perms: PermissionsService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const gerekli = this.reflector.getAllAndOverride<string[]>(REQUIRED_PERMISSION, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    const superGerekli = this.reflector.getAllAndOverride<boolean>(REQUIRED_SUPER_ADMIN, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if ((!gerekli || gerekli.length === 0) && !superGerekli) return true;

    const req = ctx.switchToHttp().getRequest<RequestWithUser>();
    const user = req.user;
    // SessionGuard'ın önce çalışması gerekir; çalışmadıysa bu bir programlama hatasıdır.
    if (!user) throw new Error('PermissionGuard için SessionGuard önce çalışmalı');
    if (superGerekli && !user.isSuperAdmin) throw new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN');
    // Süper yönetici uçları (ayarlar, kanal sırları, yöneticiler, paketler) 2FA kurmadan açılmaz
    // (28 Kasım güvenlik): yalnız parolası ele geçen hesapla SMTP/SMS ayarı değiştirilemesin.
    if (superGerekli && !user.totpConfirmed && superTotpZorunluMu()) {
      throw new ApiError(HttpStatus.FORBIDDEN, 'TOTP_REQUIRED');
    }
    if (!gerekli || gerekli.length === 0) return true;

    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);

    const eksik = gerekli.filter((k) => !yetki.permissions.includes(k));
    if (eksik.length > 0) {
      throw new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN', { permission: eksik[0]! });
    }

    // Hassas izin kullanılıyorsa 2FA kurulu olmak zorunda (TOTP_ENFORCE ile kapatılabilir).
    const hassas = gerekli.filter(isSensitive);
    if (hassas.length > 0 && !user.totpConfirmed && totpZorunluMu()) {
      throw new ApiError(HttpStatus.FORBIDDEN, 'TOTP_REQUIRED', { permission: hassas[0]! });
    }

    // Sonraki katmanlar (controller, Adım 9'daki stepup.guard) tekrar sorgulamasın.
    req.yetki = yetki;
    return true;
  }
}
