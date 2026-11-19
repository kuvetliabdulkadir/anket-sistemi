// Raporlar modülü (Faz 4).
//
// Dosya haritası:
//   lib/privacy-rules.ts                   eşik, görünür hedef, kilit, izne bağlı eşik — saf, testli
//   lib/report-view.ts                     liste satırı → sözleşme (durum, kilit, güncelleme zamanı) — saf, testli
//   repositories/release.repository.ts     görünür parti dağıtımı SQL'i (göç 043)
//   lib/report-summary.ts                  özet hesapları: ölçek puanı, KPI, günlük katılım, boyutlar — saf, testli
//   lib/report-sources.ts                  kaynaklar (gönderim / otomasyon kuralı), gönderim seçici — saf, testli
//   repositories/report-list.repository.ts rapor listesi SQL'i: sahiplik + kapsam (K8)
//   repositories/report-summary.repository.ts özet SQL'i + "rapor görüntülendi" kaydı
//   services/release.service.ts            dağıtımın çağrıldığı üç yer (doldurma, zamanlayıcı, rapor)
//   services/reports.service.ts            rapor uçlarının iş kuralları
//   controllers/reports.controller.ts      /reports …
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ReportsController } from './controllers/reports.controller.js';
import { ReleaseRepository } from './repositories/release.repository.js';
import { ReportListRepository } from './repositories/report-list.repository.js';
import { ReportSummaryRepository } from './repositories/report-summary.repository.js';
import { ReleaseService } from './services/release.service.js';
import { ReportsService } from './services/reports.service.js';

@Module({
  imports: [AuthModule], // guard'lar ve PermissionsService (izin + kapsam)
  controllers: [ReportsController],
  providers: [
    ReleaseRepository,
    ReleaseService,
    ReportListRepository,
    ReportSummaryRepository,
    ReportsService,
  ],
  exports: [ReleaseService],
})
export class ReportsModule {}
