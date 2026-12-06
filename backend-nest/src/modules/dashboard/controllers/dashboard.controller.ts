// Genel Bakış uçları (Faz 4 / 4.10). Oturum yeter: içerik kişinin kendi anketleri ya da (rapor görme
// izniyle) kapsamındaki anketler; izin denetimi serviste kümeyle yapılır. system yalnız süper yönetici.
import { Controller, Get, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { istekIp } from '../../../common/http/request-ip.js';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import {
  DashboardPeriodDto,
  DashboardTrendDto,
} from '../dto/dashboard-query.dto.js';
import { DashboardService } from '../services/dashboard.service.js';

@Controller('dashboard')
@UseGuards(SessionGuard)
@ApiTags('Genel Bakış')
export class DashboardController {
  constructor(private readonly service: DashboardService) {}

  @Get('summary')
  summary(@CurrentUser() user: SessionUser, @Query() q: DashboardPeriodDto) {
    return this.service.summary(user, q);
  }

  @Get('trend')
  trend(@CurrentUser() user: SessionUser, @Query() q: DashboardTrendDto) {
    return this.service.trend(user, q);
  }

  @Get('trend-options')
  trendOptions(@CurrentUser() user: SessionUser) {
    return this.service.trendOptions(user);
  }

  @Get('upcoming')
  upcoming(@CurrentUser() user: SessionUser) {
    return this.service.upcoming(user);
  }

  @Get('recent-waves')
  recentWaves(
    @CurrentUser() user: SessionUser,
    @Query() q: DashboardPeriodDto,
  ) {
    return this.service.recentWaves(user, q);
  }

  /** Gönderim karşılaştırması: dönemdeki son 6 elle gönderim, katılım + ortalama puan (eşik altı puan yok). */
  @Get('compare')
  compare(
    @CurrentUser() user: SessionUser,
    @Query() q: DashboardPeriodDto,
  ) {
    return this.service.compare(user, q);
  }

  @Get('automations')
  automations(@CurrentUser() user: SessionUser) {
    return this.service.automations(user);
  }

  @Get('system')
  system(@CurrentUser() user: SessionUser) {
    return this.service.system(user);
  }

  /** Deneme hakkı biten otomatik işleri yeniden kuyruğa alır (yalnız süper yönetici). */
  @Post('system/retry-failed')
  retryFailed(@CurrentUser() user: SessionUser, @Req() req: Request) {
    return this.service.retryFailed(user, istekIp(req));
  }
}
