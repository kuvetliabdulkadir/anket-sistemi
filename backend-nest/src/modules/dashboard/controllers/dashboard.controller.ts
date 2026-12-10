// Genel Bakış uçları. Oturum yeter: içerik kişinin kendi anketleri ya da (rapor görme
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

  /** Genel Bakış dönem özet kartlarını ve ana metrikleri döner. */
  @Get('summary')
  summary(@CurrentUser() user: SessionUser, @Query() q: DashboardPeriodDto) {
    return this.service.summary(user, q);
  }

  /** Seçilen dönem ve filtreye göre katılım/puan trend verisini döner. */
  @Get('trend')
  trend(@CurrentUser() user: SessionUser, @Query() q: DashboardTrendDto) {
    return this.service.trend(user, q);
  }

  /** Trend grafiği için seçilebilir anket ve soru seçeneklerini döner. */
  @Get('trend-options')
  trendOptions(@CurrentUser() user: SessionUser) {
    return this.service.trendOptions(user);
  }

  /** Yaklaşan planlı ve tekrarlayan gönderimleri listeler. */
  @Get('upcoming')
  upcoming(@CurrentUser() user: SessionUser) {
    return this.service.upcoming(user);
  }

  /** Son gönderim dalgalarının özet listesini döner. */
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

  /** Etkin otomatik gönderim kurallarının özet durumunu döner. */
  @Get('automations')
  automations(@CurrentUser() user: SessionUser) {
    return this.service.automations(user);
  }

  /** Kuyruk, servis ve arka plan işlerinin sistem sağlığı özetini döner (yalnız süper yönetici). */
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
