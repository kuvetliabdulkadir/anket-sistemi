// Oluşturucunun ihtiyaç duyduğu genel değerler (2.10): GET /meta/survey → SurveyMeta.
// Eşik alt sınırı Ayarlar → Genel'den (en az 5), üst sınır teknik tavan (K5), etiketler aktif olanlar.
// POST /meta/report-tags: düzenleyicide "+ Yeni etiket" (anket oluşturabilen herkes; aynı sayılan varsa o seçilir).
import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { istekIp } from '../../../common/http/request-ip.js';
import { ESIK_EN_AZ, ESIK_TAVANI } from '../../../common/security/privacy-limits.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import { PermissionGuard, RequirePermission } from '../../auth/guards/permission.guard.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import { ReportTagCreateDto } from '../dto/report-tag.dto.js';
import { ReportTagsRepository } from '../repositories/report-tags.repository.js';
import { SurveysRepository } from '../repositories/surveys.repository.js';
import { ReportTagsService } from '../services/report-tags.service.js';

/** Sözleşmedeki SurveyMeta. */
export interface SurveyMeta {
  thresholdFloor: number;
  thresholdMax: number;
  reportTags: string[];
  /** Ayarlar → Genel: soru başına en çok fotoğraf (1–10). */
  photoMax: number;
}

@Controller('meta')
@UseGuards(SessionGuard, PermissionGuard)
@ApiTags('Anket')
export class SurveyMetaController {
  constructor(
    private readonly surveys: SurveysRepository,
    private readonly tags: ReportTagsRepository,
    private readonly tagService: ReportTagsService,
  ) {}

  /** Anket editörü için gizlilik eşik sınırlarını ve aktif rapor etiketlerini döner. */
  @Get('survey')
  async survey(@CurrentUser() user: SessionUser): Promise<SurveyMeta> {
    const [taban, reportTags, photoMax] = await Promise.all([
      this.surveys.esikTabani(user.tenantId),
      this.tags.activeNames(user.tenantId),
      this.surveys.fotoSiniri(user.tenantId),
    ]);
    // Yayınla aynı kural (surveys.service publish): ayar 5'in altındaysa 5 sayılır.
    return { thresholdFloor: Math.max(ESIK_EN_AZ, taban ?? ESIK_EN_AZ), thresholdMax: ESIK_TAVANI, reportTags, photoMax };
  }

  /** Düzenleyiciden rapor etiketi ekler; adı aynı sayılan etiket varsa onu döner (existed: true). */
  @Post('report-tags')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('survey.create')
  addReportTag(
    @CurrentUser() user: SessionUser,
    @Body() dto: ReportTagCreateDto,
    @Req() req: Request,
  ): Promise<{ name: string; existed: boolean }> {
    return this.tagService.ensure(user, dto.name, istekIp(req));
  }
}
