// Ayarlar uçları (Faz 1 kapsamı: Genel ve Saklama).
// Sözleşme: frontend/packages/api/src/settings.ts
//
// Guard: yalnız SessionGuard; "yalnız süper admin" kuralı serviste (tasarım 7.9).
import { Body, Controller, Get, Put, Req, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { istekIp } from '../../common/request-ip.js';
import type { SessionUser } from '../auth/auth.repository.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { SessionGuard } from '../auth/session.guard.js';
import { GeneralDto, RetentionDto } from './dto/settings.dto.js';
import { SettingsService } from './settings.service.js';
import type { GeneralSettings, RetentionSettings, UpcomingPurge } from './settings.types.js';

@Controller('settings')
@UseGuards(SessionGuard)
@ApiTags('Ayarlar')
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get('general')
  general(@CurrentUser() user: SessionUser): Promise<GeneralSettings> {
    return this.settings.general(user);
  }

  @Put('general')
  saveGeneral(
    @CurrentUser() user: SessionUser,
    @Body() dto: GeneralDto,
    @Req() req: Request,
  ): Promise<GeneralSettings> {
    return this.settings.saveGeneral(user, dto, istekIp(req));
  }

  @Get('retention')
  retention(@CurrentUser() user: SessionUser): Promise<RetentionSettings> {
    return this.settings.retention(user);
  }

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
