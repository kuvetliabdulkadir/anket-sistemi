// Anket modülü (Faz 2). Plan: docs/Faz 2 Planı — Anket Oluşturucu.md
// 2.2 kategoriler, 2.3–2.6 anket oluştur/aç/taslak/yayın/yeni sürüm, 2.7 Anketlerim, 2.9 şablonlar,
// 2.10 soru bankası + rapor etiketleri + /meta/survey.
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CategoriesController } from './controllers/categories.controller.js';
import { CategoriesRepository } from './repositories/categories.repository.js';
import { CategoriesService } from './services/categories.service.js';
import { LibraryController } from './controllers/library.controller.js';
import { LibraryRepository } from './repositories/library.repository.js';
import { LibraryService } from './services/library.service.js';
import { ReportAccessController } from './controllers/report-access.controller.js';
import { ReportAccessRepository } from './repositories/report-access.repository.js';
import { ReportAccessService } from './services/report-access.service.js';
import { ReportTagsController } from './controllers/report-tags.controller.js';
import { ReportTagsRepository } from './repositories/report-tags.repository.js';
import { ReportTagsService } from './services/report-tags.service.js';
import { SurveyListController } from './controllers/survey-list.controller.js';
import { SurveyListRepository } from './repositories/survey-list.repository.js';
import { SurveyListService } from './services/survey-list.service.js';
import { SurveyMetaController } from './controllers/survey-meta.controller.js';
import { SurveysController } from './controllers/surveys.controller.js';
import { SurveysRepository } from './repositories/surveys.repository.js';
import { SurveysService } from './services/surveys.service.js';
import { TemplatesController } from './controllers/templates.controller.js';
import { TemplatesRepository } from './repositories/templates.repository.js';
import { TemplatesService } from './services/templates.service.js';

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
    ReportAccessController,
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
    ReportAccessService,
    ReportAccessRepository,
  ],
})
export class SurveysModule {}
