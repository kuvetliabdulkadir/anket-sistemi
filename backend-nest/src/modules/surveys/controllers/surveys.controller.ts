// Anket uçları (Faz 2 / 2.3–2.6): oluştur, aç, taslak kaydet, yayınla, yeni sürüm. Kurallar serviste.
// Sözleşme: frontend/packages/api/src/surveys.ts (surveysApi).
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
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
import { CreateSurveyDto, DraftDto } from '../dto/survey.dto.js';
import {
  SurveysService,
  type SurveyDraft,
} from '../services/surveys.service.js';

@Controller('surveys')
@UseGuards(SessionGuard, PermissionGuard)
@ApiTags('Anket')
export class SurveysController {
  constructor(private readonly surveys: SurveysService) {}

  /** Yeni anket: boş ya da kendi anketinin kopyası. Şablon (2.9) ve Excel (2.8) sonra. */
  @Post()
  @RequirePermission('survey.create')
  create(
    @CurrentUser() user: SessionUser,
    @Body() dto: CreateSurveyDto,
    @Req() req: Request,
  ): Promise<{ id: string }> {
    return this.surveys.create(user, dto, istekIp(req));
  }

  /** Editörün açtığı sürüm: taslak varsa taslak, yoksa yayındaki. */
  @Get(':id')
  get(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
  ): Promise<SurveyDraft> {
    return this.surveys.get(user, id);
  }

  /** Yayınlar: içerik kontrolü, tablolara açma, anlık görüntü. Hata varsa 422 SURVEY_INVALID. */
  @Post(':id/publish')
  @RequirePermission('survey.create')
  @HttpCode(HttpStatus.OK)
  publish(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<SurveyDraft> {
    return this.surveys.publish(user, id, istekIp(req));
  }

  /** Yayındaki sürümden yeni taslak (v+1). Taslak zaten varsa onu döner. */
  @Post(':id/new-version')
  @RequirePermission('survey.create')
  @HttpCode(HttpStatus.OK)
  newVersion(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<SurveyDraft> {
    return this.surveys.newVersion(user, id, istekIp(req));
  }

  /** Taslağın tamamını kaydeder. Etag eskiyse 409 SURVEY_CONFLICT. */
  @Put(':id/draft')
  @RequirePermission('survey.create')
  saveDraft(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Body() dto: DraftDto,
  ): Promise<{ etag: string; savedAt: string }> {
    return this.surveys.saveDraft(user, id, dto);
  }
}
