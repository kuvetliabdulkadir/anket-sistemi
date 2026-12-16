// Auth uçları. Kural: controller HTTP bilir, SQL bilmez — iş AuthService'te.
// Sözleşme: frontend/packages/api/src/panel.ts (authApi) ve client.ts (credentials: 'include').
import {
  Body,
  Controller,
  HttpCode,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { LoginRateLimitGuard } from '../../../common/http/rate-limit.guard.js';
import { istekIp, istekUA } from '../../../common/http/request-ip.js';
import { AuthService } from '../services/auth.service.js';
import { CurrentUser } from '../guards/current-user.decorator.js';
import { SESSION_COOKIE, sessionCookieOptions } from '../lib/cookie.js';
import { AllowPasswordChange, AllowTotpPending, SessionGuard } from '../guards/session.guard.js';
import type { SessionUser } from '../repositories/auth.repository.js';
import { ChangePasswordDto } from '../dto/change-password.dto.js';
import { LoginDto } from '../dto/login.dto.js';
import { ApiTags } from '@nestjs/swagger';
import { runAsSystem } from '../../../db/tenant-context.js';

@Controller('auth')
@ApiTags('Kimlik')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly cfg: ConfigService,
  ) {}

  /**
   * Giriş. Başarılıysa oturum çerezi yazılır.
   * Yanıt: { mustChangePassword, needsTotp } — ekran buna göre yönlendirir.
   */
  @Post('login')
  @HttpCode(200)
  // IP bazlı fren: hesap kilidi tek hesabı korur, bu da e-posta listesi denemeyi durdurur.
  @UseGuards(LoginRateLimitGuard)
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ mustChangePassword: boolean; needsTotp: boolean }> {
    // Kullanıcı kurum bilinmeden e-postadan bulunur.
    const sonuc = await runAsSystem(() => this.auth.login(dto.email, dto.password, istekIp(req), istekUA(req)));

    res.cookie(SESSION_COOKIE, sonuc.sessionId, this.cerezAyarlari());

    return { mustChangePassword: sonuc.mustChangePassword, needsTotp: sonuc.needsTotp };
  }

  /** Çıkış. Oturum kapatılır, çerez silinir. Yanıt gövdesi yok (204). */
  @Post('logout')
  @HttpCode(204)
  @UseGuards(SessionGuard)
  @AllowPasswordChange()
  // Kod ekranında "vazgeç" diyen kullanıcı çıkış yapabilmeli.
  @AllowTotpPending()
  async logout(
    @CurrentUser() user: SessionUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.auth.logout(user.sessionId, user.userId, user.tenantId, istekIp(req));
    res.clearCookie(SESSION_COOKIE, this.cerezAyarlari());
  }

  /** Parola değiştirme. Geçici parolayla giren kullanıcı da buraya girebilir. */
  @Post('password')
  @HttpCode(204)
  @UseGuards(SessionGuard, LoginRateLimitGuard)
  @AllowPasswordChange()
  async changePassword(
    @CurrentUser() user: SessionUser,
    @Body() dto: ChangePasswordDto,
    @Req() req: Request,
  ): Promise<void> {
    await this.auth.changePassword(
      user.userId,
      user.tenantId,
      user.sessionId,
      dto.currentPassword,
      dto.newPassword,
      istekIp(req),
    );
  }

  private cerezAyarlari() {
    return sessionCookieOptions(this.cfg.get('NODE_ENV') === 'production');
  }
}
