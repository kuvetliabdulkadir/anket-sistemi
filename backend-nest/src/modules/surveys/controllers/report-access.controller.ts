// Rapor erişimi uçları (göç 075): anket sahibi raporu kimin göreceğini seçer.
// Sözleşme: frontend/packages/api/src/surveys.ts (reportAccess).
import { Body, Controller, Get, Param, Put, Query, Req, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { istekIp } from '../../../common/http/request-ip.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import { PermissionGuard, RequirePermission } from '../../auth/guards/permission.guard.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import { ReportAccessCandidatesQueryDto, ReportAccessDto } from '../dto/report-access.dto.js';
import { ReportAccessService } from '../services/report-access.service.js';

@Controller('surveys')
@UseGuards(SessionGuard, PermissionGuard)
@ApiTags('Anket')
export class ReportAccessController {
  constructor(private readonly service: ReportAccessService) {}

  /** Anketin rapor erişim ayarlarını ve yetkili kullanıcı listesini döner. */
  @Get(':id/report-access')
  @RequirePermission('survey.create')
  get(@CurrentUser() user: SessionUser, @Param('id') id: string) {
    return this.service.get(user, id);
  }

  /** Listeye eklenebilecek kişiler: rapor görme izni olan etkin kullanıcılar (en çok 50). */
  @Get(':id/report-access/candidates')
  @RequirePermission('survey.create')
  candidates(@CurrentUser() user: SessionUser, @Param('id') id: string, @Query() q: ReportAccessCandidatesQueryDto) {
    return this.service.candidates(user, id, q.q);
  }

  /** Anketin rapor erişim ayarlarını ve yetkili kullanıcı listesini günceller. */
  @Put(':id/report-access')
  @RequirePermission('survey.create')
  put(@CurrentUser() user: SessionUser, @Param('id') id: string, @Body() dto: ReportAccessDto, @Req() req: Request) {
    return this.service.put(user, id, dto, istekIp(req));
  }
}
