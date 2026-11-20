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
  BreakdownQueryDto,
  ReportListQueryDto,
  ReportWaveQueryDto,
} from '../dto/report-query.dto.js';
import { ReportBreakdownService } from '../services/report-breakdown.service.js';
import { ReportQuestionsService } from '../services/report-questions.service.js';
import { ReportsService } from '../services/reports.service.js';

@Controller('reports')
@UseGuards(SessionGuard, PermissionGuard)
@ApiTags('Raporlar')
export class ReportsController {
  constructor(
    private readonly service: ReportsService,
    private readonly sorular: ReportQuestionsService,
    private readonly kirilim: ReportBreakdownService,
  ) {}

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

  @Get(':id/questions')
  @RequirePermission('report.view')
  questions(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Query() q: ReportWaveQueryDto,
  ) {
    return this.sorular.questions(user, id, q.wave ?? null);
  }

  @Get(':id/questions/:qid/other')
  @RequirePermission('report.view')
  other(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Param('qid') qid: string,
    @Query() q: ReportWaveQueryDto,
  ) {
    return this.sorular.other(user, id, qid, q.wave ?? null);
  }

  @Get(':id/breakdown')
  @RequirePermission('report.view')
  breakdown(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Query() q: BreakdownQueryDto,
  ) {
    return this.kirilim.breakdown(user, id, q);
  }
}
