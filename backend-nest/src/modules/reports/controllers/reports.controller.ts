// Rapor uçları (Faz 4). İzin: report.view; hangi raporun görüneceği sahiplik + kapsamla (K8).
import { Controller, Get, Param, Query, Req, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { istekIp } from '../../../common/http/request-ip.js';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import {
  PermissionGuard,
  RequirePermission,
} from '../../auth/guards/permission.guard.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import {
  ReportListQueryDto,
  ReportWaveQueryDto,
} from '../dto/report-query.dto.js';
import { ReportsService } from '../services/reports.service.js';

@Controller('reports')
@UseGuards(SessionGuard, PermissionGuard)
@ApiTags('Raporlar')
export class ReportsController {
  constructor(private readonly service: ReportsService) {}

  @Get()
  @RequirePermission('report.view')
  list(@CurrentUser() user: SessionUser, @Query() q: ReportListQueryDto) {
    return this.service.list(user, q);
  }

  @Get(':id')
  @RequirePermission('report.view')
  summary(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Query() q: ReportWaveQueryDto,
    @Req() req: Request,
  ) {
    return this.service.summary(user, id, q.wave ?? null, istekIp(req));
  }
}
