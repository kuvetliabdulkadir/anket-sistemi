// GET /api/me — oturumdaki kişi. Yanıt biçimi sözleşmedeki Me tipine birebir uyar
// (frontend/packages/api/src/panel.ts). Ekranlar menüyü ve butonları buna göre gösterir.
//
// İzinler PermissionsService'ten gelir: guard da aynı kaynağı kullanır, böylece ekranın
// gördüğü izinle sunucunun uyguladığı izin ayrışmaz.
import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { SENSITIVE_CODES } from '../../../common/security/permissions.js';
import { totpZorunluMu } from '../../../common/security/totp-enforce.js';
import { PermissionsService } from '../../auth/services/permissions.service.js';
import { TotpService } from '../../auth/services/totp.service.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import { AllowPasswordChange, AllowTotpPending, SessionGuard } from '../../auth/guards/session.guard.js';
import { ApiTags } from '@nestjs/swagger';
import { MePhoneService } from '../services/me-phone.service.js';

/** Kendi telefonu: boş ya da null → kaldır. */
class PhoneDto {
  @IsOptional() @IsString() @MaxLength(30) phone!: string | null;
}

/** Sözleşmedeki Me tipi + sonradan eklenen iki alan. */
interface Me {
  id: string;
  name: string;
  packageName: string | null;
  isAdmin: boolean;
  permissions: string[];
  /** 2FA kurulu mu (Adım 8'de ekranlarda kullanılacak). */
  totpEnabled: boolean;
  /** Geçici parola: ekran parola değiştirmeye yönlendirir. */
  mustChangePassword: boolean;
  /** Hassas izni var mı: varsa panel 2FA kurulumunu zorunlu gösterir. */
  totpRequired: boolean;
  /** Giriş yarım: TOTP kodu bekleniyor. Ekran kod sayfasına yönlendirir. */
  needsTotp: boolean;
  /** Kalan kurtarma kodu; 2FA kurulu değilse null. Azalınca ekran yenilemeyi önerir. */
  recoveryCodesLeft: number | null;
}

@Controller('me')
@ApiTags('Oturum')
export class MeController {
  constructor(
    private readonly perms: PermissionsService,
    private readonly phone: MePhoneService,
    private readonly totp: TotpService,
  ) {}

  /** Kendi telefonunu yazar (test SMS'i bu numaraya gider — Faz 3, K3). */
  @Put('phone')
  @UseGuards(SessionGuard)
  setPhone(@CurrentUser() user: SessionUser, @Body() b: PhoneDto): Promise<{ phoneLast4: string | null }> {
    return this.phone.set(user.userId, b.phone ?? null);
  }

  /** Giriş yapan kullanıcının kendisi: izinleri, paketi ve 2FA durumu. */
  @Get()
  @UseGuards(SessionGuard)
  // Geçici parolalı kullanıcı da kendini okuyabilmeli, yoksa ekran kimi yönlendireceğini bilemez.
  @AllowPasswordChange()
  // Sayfa yenilenince ekranın "kod bekleniyor" durumunu öğrenebilmesi için.
  @AllowTotpPending()
  async me(@CurrentUser() user: SessionUser): Promise<Me> {
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);

    return {
      id: user.userId,
      name: user.name,
      packageName: yetki.packageName,
      isAdmin: user.isSuperAdmin,
      permissions: yetki.permissions,
      totpEnabled: user.totpConfirmed,
      mustChangePassword: user.mustChangePassword,
      // Hassas izni olup TOTP kurmamış kullanıcı o izinleri kullanamaz (permission.guard).
      totpRequired: totpZorunluMu() && hassasVarMi(yetki.permissions) && !user.totpConfirmed,
      needsTotp: user.totpPending,
      recoveryCodesLeft: await this.totp.recoveryLeft(user.userId, user.totpConfirmed),
    };
  }
}

/** Kullanıcının izinleri arasında hassas olan var mı? */
function hassasVarMi(kodlar: readonly string[]): boolean {
  return kodlar.some((k) => SENSITIVE_CODES.has(k));
}
