// Oluşturucunun ihtiyaç duyduğu genel değerler (2.10): GET /meta/survey → SurveyMeta.
// Eşik alt sınırı Ayarlar → Genel'den (en az 5), üst sınır teknik tavan (K5), etiketler aktif olanlar.
import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ESIK_EN_AZ, ESIK_TAVANI } from '../../../common/security/privacy-limits.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { CurrentUser } from '../../auth/guards/current-user.decorator.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import { ReportTagsRepository } from '../repositories/report-tags.repository.js';
import { SurveysRepository } from '../repositories/surveys.repository.js';

/** Sözleşmedeki SurveyMeta. */
export interface SurveyMeta {
  thresholdFloor: number;
  thresholdMax: number;
  reportTags: string[];
}

@Controller('meta')
@UseGuards(SessionGuard)
@ApiTags('Anket')
export class SurveyMetaController {
  constructor(
    private readonly surveys: SurveysRepository,
    private readonly tags: ReportTagsRepository,
  ) {}

  /** Anket editörü için gizlilik eşik sınırlarını ve aktif rapor etiketlerini döner. */
  @Get('survey')
  async survey(@CurrentUser() user: SessionUser): Promise<SurveyMeta> {
    const [taban, reportTags] = await Promise.all([
      this.surveys.esikTabani(user.tenantId),
      this.tags.activeNames(user.tenantId),
    ]);
    // Yayınla aynı kural (surveys.service publish): ayar 5'in altındaysa 5 sayılır.
    return { thresholdFloor: Math.max(ESIK_EN_AZ, taban ?? ESIK_EN_AZ), thresholdMax: ESIK_TAVANI, reportTags };
  }
}
