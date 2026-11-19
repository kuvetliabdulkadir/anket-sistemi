// Anketlerim uçları (Faz 2 / 2.7). Sözleşme: frontend/packages/api/src/surveyList.ts.
// Bu controller modülde SurveysController'dan ÖNCE kayıtlı: "/surveys/search" sabit yolu
// "/surveys/:id" kalıbından önce eşleşmeli.
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { istekIp } from '../../../common/http/request-ip.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import {
  PermissionGuard,
  RequirePermission,
} from '../../auth/guards/permission.guard.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import { ArchiveDto, SurveySearchDto } from '../dto/survey-list.dto.js';
import {
  SurveyListService,
  type SurveyDetail,
} from '../services/survey-list.service.js';
import type { SurveySummary, SurveyTab } from '../lib/survey-list.js';
import { SurveysService } from '../services/surveys.service.js';

@Controller('surveys')
@UseGuards(SessionGuard, PermissionGuard)
@ApiTags('Anket')
export class SurveyListController {
  constructor(
    private readonly list: SurveyListService,
    private readonly surveys: SurveysService,
  ) {}

  /** Kişinin kendi anketleri. */
  @Get()
  all(@CurrentUser() user: SessionUser): Promise<SurveySummary[]> {
    return this.list.list(user);
  }

  /** Süzgeçli liste + sekme sayıları (sayılar durum dışındaki süzgeçlerle). */
  @Get('search')
  search(
    @CurrentUser() user: SessionUser,
    @Query() q: SurveySearchDto,
  ): Promise<{ items: SurveySummary[]; counts: Record<SurveyTab, number> }> {
    return this.list.search(user, q);
  }

  /** Toplu arşiv: yalnız tamamlanmış anketler; arşivlenen sayısı döner. */
  @Post('archive')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('survey.create')
  archive(
    @CurrentUser() user: SessionUser,
    @Body() dto: ArchiveDto,
    @Req() req: Request,
  ): Promise<{ count: number }> {
    return this.list.archive(user, dto.ids, istekIp(req));
  }

  @Get(':id/detail')
  detail(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
  ): Promise<SurveyDetail> {
    return this.list.detail(user, id);
  }

  /** "… (kopya)" başlıklı yeni taslak. */
  @Post(':id/duplicate')
  @RequirePermission('survey.create')
  duplicate(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<{ id: string }> {
    return this.surveys.duplicate(user, id, istekIp(req));
  }

  @Post(':id/unarchive')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission('survey.create')
  unarchive(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.list.unarchive(user, id, istekIp(req));
  }

  /** Taslağı siler (kalıcı değil). Taslak değilse 409 SURVEY_STATE. */
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission('survey.create')
  remove(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.list.remove(user, id, istekIp(req));
  }
}
