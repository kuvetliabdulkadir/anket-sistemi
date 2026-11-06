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
import { LoginRateLimitGuard } from '../../common/rate-limit.guard.js';
import { AuthService } from './auth.service.js';
import { CurrentUser } from './current-user.decorator.js';
import { SESSION_COOKIE, sessionCookieOptions } from './cookie.js';
import { AllowPasswordChange, AllowTotpPending, SessionGuard } from './session.guard.js';
import type { SessionUser } from './auth.repository.js';
import { ChangePasswordDto } from './dto/change-password.dto.js';
import { LoginDto } from './dto/login.dto.js';

@Controller('auth')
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
    const sonuc = await this.auth.login(dto.email, dto.password, istekIp(req), istekUA(req));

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
  @UseGuards(SessionGuard)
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

/** İstemci IP'si. Nginx arkasında çalışacağı için X-Forwarded-For öncelikli. */
function istekIp(req: Request): string | null {
  const iletilen = req.headers['x-forwarded-for'];
  if (typeof iletilen === 'string' && iletilen.length > 0) {
    return iletilen.split(',')[0]!.trim();
  }
  return req.ip ?? null;
}

function istekUA(req: Request): string | null {
  const ua = req.headers['user-agent'];
  return typeof ua === 'string' ? ua.slice(0, 500) : null;
}
