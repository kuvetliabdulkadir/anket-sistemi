// Anket modülü (Faz 2). Plan: docs/Faz 2 Planı — Anket Oluşturucu.md
// 2.2 kategoriler, 2.3–2.6 anket oluştur/aç/taslak/yayın/yeni sürüm, 2.7 Anketlerim, 2.9 şablonlar,
// 2.10 soru bankası + rapor etiketleri + /meta/survey.
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CategoriesController } from './categories.controller.js';
import { CategoriesRepository } from './categories.repository.js';
import { CategoriesService } from './categories.service.js';
import { LibraryController } from './library.controller.js';
import { LibraryRepository } from './library.repository.js';
import { LibraryService } from './library.service.js';
import { ReportTagsController } from './report-tags.controller.js';
import { ReportTagsRepository } from './report-tags.repository.js';
import { ReportTagsService } from './report-tags.service.js';
import { SurveyListController } from './survey-list.controller.js';
import { SurveyListRepository } from './survey-list.repository.js';
import { SurveyListService } from './survey-list.service.js';
import { SurveyMetaController } from './survey-meta.controller.js';
import { SurveysController } from './surveys.controller.js';
import { SurveysRepository } from './surveys.repository.js';
import { SurveysService } from './surveys.service.js';
import { TemplatesController } from './templates.controller.js';
import { TemplatesRepository } from './templates.repository.js';
import { TemplatesService } from './templates.service.js';

@Module({
  imports: [AuthModule],
  // Sıra önemli: SurveyListController'ın /surveys/search yolu /surveys/:id'den önce eşleşmeli.
  controllers: [
    CategoriesController,
    SurveyListController,
    SurveysController,
    TemplatesController,
    LibraryController,
    ReportTagsController,
    SurveyMetaController,
  ],
  providers: [
    CategoriesService,
    CategoriesRepository,
    SurveysService,
    SurveysRepository,
    SurveyListService,
    SurveyListRepository,
    TemplatesService,
    TemplatesRepository,
    LibraryService,
    LibraryRepository,
    ReportTagsService,
    ReportTagsRepository,
  ],
})
export class SurveysModule {}
