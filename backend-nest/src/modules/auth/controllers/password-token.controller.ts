// Davet ve parola sıfırlama uçları.
//
// Bağlantıyla gelen uçlar oturum İSTEMEZ: kullanıcının henüz parolası yok ya da unutmuş.
// Güvenlik bağlantının kendisinden gelir (32 bayt rastgele, 24 saat, tek kullanımlık).
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Logger,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { ApiError } from '../../../common/http/api-error.js';
import { LoginRateLimitGuard } from '../../../common/http/rate-limit.guard.js';
import { istekIp } from '../../../common/http/request-ip.js';
import type { SessionUser } from '../repositories/auth.repository.js';
import { CurrentUser } from '../guards/current-user.decorator.js';
import { ForgotPasswordDto, InviteUserDto, SetPasswordDto } from '../dto/password-token.dto.js';
import { PasswordTokenService, type TokenBilgisi } from '../services/password-token.service.js';
import { SessionGuard } from '../guards/session.guard.js';
import { ApiOperation, ApiTags } from '@nestjs/swagger';

@Controller()
@ApiTags('Kimlik')
export class PasswordTokenController {
  private readonly log = new Logger('Davet');

  constructor(private readonly service: PasswordTokenService) {}

  // ---------- Bağlantıyla gelen (oturumsuz) uçlar ----------

  // NOT: Bu iki uçta açıklama @ApiOperation ile açıkça yazılı. Sebebi: Swagger eklentisi
  // uçtan önceki İLK yorumu okuyor ve yukarıdaki "----------" bölüm ayracını yorum sanıp
  // boş özet üretiyor. Diğer uçlarda JSDoc yeterli.
  /** Bağlantı geçerli mi, kime ait. Ekran "Merhaba X, parolanı belirle" diyebilsin. */
  @ApiOperation({ summary: 'Davet / sıfırlama bağlantısının geçerliliğini sorar' })
  @Get('auth/password-token/:token')
  @UseGuards(LoginRateLimitGuard)
  inspect(@Param('token') token: string): Promise<TokenBilgisi> {
    return this.service.inspect(token);
  }

  /** Parolayı kurar (davet veya sıfırlama). */
  @Post('auth/password-token/:token')
  @HttpCode(204)
  @UseGuards(LoginRateLimitGuard)
  async setPassword(
    @Param('token') token: string,
    @Body() dto: SetPasswordDto,
    @Req() req: Request,
  ): Promise<void> {
    await this.service.setPassword(token, dto.password, istekIp(req));
  }

  /**
   * Parolamı unuttum. Kullanıcı olsa da olmasa da 204 döner: dışarıdan
   * "bu e-posta kayıtlı mı" sorusu sorulamasın.
   */
  @Post('auth/forgot-password')
  @HttpCode(204)
  @UseGuards(LoginRateLimitGuard)
  async forgot(@Body() dto: ForgotPasswordDto, @Req() req: Request): Promise<void> {
    const sonuc = await this.service.requestReset(dto.email.trim(), istekIp(req));
    // SMTP gelene kadar bağlantı sunucu kaydına YALNIZ açıkça istenirse düşer
    // (LOG_RESET_LINKS=true, geliştirme için). Varsayılan kapalı: ayar unutulursa bağlantı
    // yazılmaz, çünkü günlüğü okuyabilen herkes o hesabın parolasını belirleyebilirdi.
    // Üretimde ayar açık olsa bile yazılmaz. SMTP bağlanana dek bağlantıyı yönetici
    // üretir: POST /users/:id/invite.
    if (
      sonuc &&
      process.env.LOG_RESET_LINKS === 'true' &&
      process.env.NODE_ENV !== 'production'
    ) {
      this.log.log(`Sıfırlama bağlantısı: ${sonuc.link}`);
    }
  }

  // ---------- Yönetici uçları (oturum + admin) ----------

  /**
   * Yeni yönetici kullanıcı davet eder. Parola ALINMAZ.
   * Yanıttaki bağlantı şimdilik panelde gösteriliyor; SMTP bağlanınca e-postayla gider.
   */
  @ApiOperation({ summary: 'Yeni yönetici davet eder (parola alınmaz, bağlantı döner)' })
  @Post('users/invite')
  @HttpCode(201)
  @UseGuards(SessionGuard)
  async invite(
    @CurrentUser() user: SessionUser,
    @Body() dto: InviteUserDto,
    @Req() req: Request,
  ): Promise<{ userId: string; link: string; expiresAt: string }> {
    // Kullanıcı yönetimi şimdilik yalnız süper adminde (Yöneticiler ekranı gelince
    // managers.* izinleriyle değişecek).
    if (!user.isSuperAdmin) throw new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN');

    const sonuc = await this.service.inviteNewUser(
      user.tenantId,
      dto.name.trim(),
      dto.email.trim(),
      user.userId,
      istekIp(req),
    );
    return { userId: sonuc.userId, link: sonuc.link, expiresAt: sonuc.expiresAt.toISOString() };
  }

  /** Daveti yeniler (süresi dolmuşsa veya e-posta ulaşmadıysa). */
  @Post('users/:id/invite')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async reinvite(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<{ userId: string; link: string; expiresAt: string }> {
    if (!user.isSuperAdmin) throw new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN');

    const sonuc = await this.service.reinvite(id, user.tenantId, user.userId, istekIp(req));
    return { userId: sonuc.userId, link: sonuc.link, expiresAt: sonuc.expiresAt.toISOString() };
  }
}
