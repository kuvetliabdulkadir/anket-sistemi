// Ayarlar uçları: Genel, Doldurma ekranı ve Saklama.
// Sözleşme: frontend/packages/api/src/settings.ts
//
// Guard: yalnız SessionGuard; "yalnız süper admin" kuralı serviste (tasarım 7.9).
import { Body, Controller, Get, Put, Req, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { istekIp } from '../../../common/http/request-ip.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import { PermissionGuard, RequireSuperAdmin } from '../../auth/guards/permission.guard.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import { FillScreenDto, GeneralDto, PhotoSettingsDto, RetentionDto } from '../dto/settings.dto.js';
import { SettingsService } from '../services/settings.service.js';
import type { FillScreenSettings, GeneralSettings, RetentionSettings, UpcomingPurge } from '../settings.types.js';

@Controller('settings')
@UseGuards(SessionGuard, PermissionGuard)
@RequireSuperAdmin()
@ApiTags('Ayarlar')
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  /** Genel ayarlar: kurum adı, logo, dil, saat dilimi, rapor eşiği alt sınırı. */
  @Get('general')
  general(@CurrentUser() user: SessionUser): Promise<GeneralSettings> {
    return this.settings.general(user);
  }

  /** Genel ayarları kaydeder; değişiklik denetime önce/sonra farkıyla yazılır. */
  @Put('general')
  saveGeneral(
    @CurrentUser() user: SessionUser,
    @Body() dto: GeneralDto,
    @Req() req: Request,
  ): Promise<GeneralSettings> {
    return this.settings.saveGeneral(user, dto, istekIp(req));
  }

  /** Doldurma ekranı: yeni anketlerin varsayılan karşılama/teşekkür metni + logo konumu. */
  @Get('fill')
  fillScreen(@CurrentUser() user: SessionUser): Promise<FillScreenSettings> {
    return this.settings.fillScreen(user);
  }

  /** Doldurma ekranının varsayılan karşılama/teşekkür metinlerini ve logo konumunu kaydeder. */
  @Put('fill')
  saveFillScreen(
    @CurrentUser() user: SessionUser,
    @Body() dto: FillScreenDto,
    @Req() req: Request,
  ): Promise<FillScreenSettings> {
    return this.settings.saveFillScreen(user, dto, istekIp(req));
  }

  /** Kurumun fotoğraf kotası ve gönderim sonrası saklama süresi. */
  @Get('photos')
  photos(@CurrentUser() user: SessionUser) {
    return this.settings.photos(user);
  }

  /** Fotoğraf sınırlarını günceller. */
  @Put('photos')
  savePhotos(@CurrentUser() user: SessionUser, @Body() dto: PhotoSettingsDto, @Req() req: Request) {
    return this.settings.savePhotos(user, dto, istekIp(req));
  }

  /** Saklama süreleri (yıl). Şemada gün olarak tutulur. */
  @Get('retention')
  retention(@CurrentUser() user: SessionUser): Promise<RetentionSettings> {
    return this.settings.retention(user);
  }

  /** Saklama sürelerini kaydeder. Günlük en az 1 yıl olmak zorunda. */
  @Put('retention')
  saveRetention(
    @CurrentUser() user: SessionUser,
    @Body() dto: RetentionDto,
    @Req() req: Request,
  ): Promise<RetentionSettings> {
    return this.settings.saveRetention(user, dto, istekIp(req));
  }

  /** Silinmeden 30 gün önce uyarı listesi. */
  @Get('retention/upcoming')
  upcoming(@CurrentUser() user: SessionUser): Promise<UpcomingPurge[]> {
    return this.settings.upcomingPurges(user);
  }
}
