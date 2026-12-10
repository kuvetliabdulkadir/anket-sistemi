// TOTP uçları. QR görüntüsü sunucuda üretilip data-URL olarak gönderiliyor;
// böylece frontend'e QR kütüphanesi eklemek gerekmiyor.
import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import QRCode from 'qrcode';
import { LoginRateLimitGuard } from '../../../common/http/rate-limit.guard.js';
import { istekIp } from '../../../common/http/request-ip.js';
import type { SessionUser } from '../repositories/auth.repository.js';
import { CurrentUser } from '../guards/current-user.decorator.js';
import { StepUpDto, TotpCodeDto } from '../dto/totp.dto.js';
import { AllowPasswordChange, AllowTotpPending, SessionGuard } from '../guards/session.guard.js';
import { TotpService } from '../services/totp.service.js';
import { ApiTags } from '@nestjs/swagger';

/** Süper yöneticinin başka bir yöneticinin 2FA'sını sıfırlaması (telefon kayboldu). */
@Controller('users')
@ApiTags('Kimlik')
export class TotpAdminController {
  constructor(private readonly totp: TotpService) {}

  /** Süper yöneticinin başka bir yöneticinin 2FA kurulumunu sıfırlaması. */
  @Post(':id/totp/reset')
  @HttpCode(204)
  @UseGuards(SessionGuard)
  async reset(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<void> {
    await this.totp.adminReset(user, id, istekIp(req));
  }
}

@Controller('auth/totp')
@ApiTags('Kimlik')
export class TotpController {
  constructor(private readonly totp: TotpService) {}

  /**
   * Kurulumu başlatır: QR ve secret döner, henüz onaylanmaz.
   * Yeniden çağrılırsa yeni secret üretilir (yarım kalan kurulum silinir).
   */
  @Post('setup')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  @AllowPasswordChange()
  async setup(
    @CurrentUser() user: SessionUser,
    @Req() req: Request,
  ): Promise<{ qrDataUrl: string; secret: string }> {
    const { uri, secret } = await this.totp.setup(
      user.userId,
      user.tenantId,
      user.email ?? user.name,
      istekIp(req),
    );

    // QR'ı sunucuda üret: ekran yalnız <img src=...> koyacak.
    const qrDataUrl = await QRCode.toDataURL(uri, { errorCorrectionLevel: 'M', margin: 1, width: 240 });
    return { qrDataUrl, secret };
  }

  /** Kurulumu onaylar; kurtarma kodları BİR KEZ döner. */
  @Post('confirm')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  @AllowPasswordChange()
  async confirm(
    @CurrentUser() user: SessionUser,
    @Body() dto: TotpCodeDto,
    @Req() req: Request,
  ): Promise<{ recoveryCodes: string[] }> {
    return this.totp.confirm(user.userId, user.tenantId, dto.code, istekIp(req));
  }

  /**
   * TOTP'yi kaldırır. Hassas izni olan kullanıcıda reddedilir; son 5 dakikada kod
   * doğrulanmamışsa 403 STEPUP_REQUIRED döner (ekran kod sorup yeniden dener).
   */
  @Delete()
  @HttpCode(204)
  @UseGuards(SessionGuard)
  async remove(@CurrentUser() user: SessionUser, @Req() req: Request): Promise<void> {
    await this.totp.remove(
      user.userId,
      user.tenantId,
      user.isSuperAdmin,
      user.stepupAt,
      istekIp(req),
    );
  }

  /**
   * Girişin ikinci adımı. Oturum "TOTP bekliyor" durumundayken çağrılır;
   * 6 haneli kod veya kurtarma kodu kabul edilir.
   */
  @Post()
  @HttpCode(200)
  // Kod deneme saldırısına karşı aynı IP freni; guard sırası soldan sağa.
  @UseGuards(SessionGuard, LoginRateLimitGuard)
  // Bekleyen oturumun girebileceği tek yer burası (ve çıkış).
  @AllowTotpPending()
  @AllowPasswordChange()
  async verify(
    @CurrentUser() user: SessionUser,
    @Body() dto: TotpCodeDto,
    @Req() req: Request,
  ): Promise<{ usedRecoveryCode: boolean; remainingRecoveryCodes: number }> {
    return this.totp.verifyLogin(
      user.userId,
      user.tenantId,
      user.sessionId,
      dto.code,
      istekIp(req),
    );
  }

  /** Kurtarma kodlarını yeniler; son 5 dk'da kod yoksa 403 STEPUP_REQUIRED. Yeni kodlar BİR KEZ döner. */
  @Post('recovery-codes')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async regenerate(
    @CurrentUser() user: SessionUser,
    @Req() req: Request,
  ): Promise<{ recoveryCodes: string[] }> {
    return this.totp.regenerateRecovery(user.userId, user.tenantId, user.stepupAt, istekIp(req));
  }

  /** Hassas işlem öncesi yeniden doğrulama (Adım 9'daki stepup.guard bunu ister). */
  @Post('stepup')
  @HttpCode(204)
  @UseGuards(SessionGuard, LoginRateLimitGuard)
  async stepup(
    @CurrentUser() user: SessionUser,
    @Body() dto: StepUpDto,
    @Req() req: Request,
  ): Promise<void> {
    await this.totp.stepUp(
      user.userId,
      user.tenantId,
      user.sessionId,
      dto.code,
      istekIp(req),
      dto.reason,
    );
  }
}
