// Raporlar modülü (Faz 4).
//
// Dosya haritası:
//   lib/privacy-rules.ts                   eşik, görünür hedef, kilit, izne bağlı eşik — saf, testli
//   lib/report-view.ts                     liste satırı → sözleşme (durum, kilit, güncelleme zamanı) — saf, testli
//   repositories/release.repository.ts     görünür parti dağıtımı SQL'i (göç 043)
//   repositories/report-list.repository.ts rapor listesi SQL'i: sahiplik + kapsam (K8)
//   services/release.service.ts            dağıtımın çağrıldığı üç yer (doldurma, zamanlayıcı, rapor)
//   services/reports.service.ts            rapor uçlarının iş kuralları
//   controllers/reports.controller.ts      /reports …
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ReportsController } from './controllers/reports.controller.js';
import { ReleaseRepository } from './repositories/release.repository.js';
import { ReportListRepository } from './repositories/report-list.repository.js';
import { ReleaseService } from './services/release.service.js';
import { ReportsService } from './services/reports.service.js';

@Module({
  imports: [AuthModule], // guard'lar ve PermissionsService (izin + kapsam)
  controllers: [ReportsController],
  providers: [
    ReleaseRepository,
    ReleaseService,
    ReportListRepository,
    ReportsService,
  ],
  exports: [ReleaseService],
})
export class ReportsModule {}
