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
//   lib/question-meta.ts                   soru kartı üst bilgisi: sürümler arası birleştirme, ölçek etiketleri — saf, testli
//   lib/question-results.ts                soru tipine göre toplu sonuç, eşik, sayıda uç kırpma — saf, testli
//   repositories/report-questions.repository.ts sorular sekmesi SQL'i + "Diğer" metinleri
//   services/report-context.service.ts     her rapor ucunun ortak başı: erişim, dağıtım, seçim, eşik, kilit
//   services/report-questions.service.ts   sorular sekmesi (questions, other)
//   lib/breakdown.ts                       karşılaştırma: ölçütler, gruplar, eşik + tamamlayıcı gizleme — saf, testli
//   repositories/report-breakdown.repository.ts karşılaştırma SQL'i (cevap yolları, puanlar, birimler, rol adları)
//   services/report-breakdown.service.ts   karşılaştırma sekmesi (birim ağacı, bayi, kişi türü)
//   lib/comments.ts                        yorumlar: gruplar, opak kimlik, karışık sıra, arama — saf, testli
//   repositories/report-comments.repository.ts yorum SQL'i (maskeli liste, şifreli asıllar)
//   services/raw-gate.service.ts           ham içerik kapısı: izin → 2FA → gerekçe → kod → kayıt (K6)
//   services/report-comments.service.ts    yorumlar sekmesi (liste, ham liste, tek ham yorum)
//   lib/respondent-lines.ts                döküm: cevabı okunur satıra çevirme, soru grupları — saf, testli
//   repositories/report-respondents.repository.ts isimli cevaplar + soru satırları
//   services/report-respondents.service.ts kişi/soru dökümü (yalnız isimli, K6 kapısıyla)
//   repositories/report-exports.repository.ts dışa aktarma kaydı + denetim satırı (tek işlem)
//   services/report-exports.service.ts     dışa aktarma işi: izin, kilit, kişi/ham parça kapısı (K9)
//   services/reports.service.ts            liste ve özet
//   controllers/reports.controller.ts      /reports …
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ReportsController } from './controllers/reports.controller.js';
import { ReleaseRepository } from './repositories/release.repository.js';
import { ReportListRepository } from './repositories/report-list.repository.js';
import { ReportExportsRepository } from './repositories/report-exports.repository.js';
import { ReportRespondentsRepository } from './repositories/report-respondents.repository.js';
import { ReportCommentsRepository } from './repositories/report-comments.repository.js';
import { ReportBreakdownRepository } from './repositories/report-breakdown.repository.js';
import { ReportQuestionsRepository } from './repositories/report-questions.repository.js';
import { ReportSummaryRepository } from './repositories/report-summary.repository.js';
import { ReleaseService } from './services/release.service.js';
import { RawGateService } from './services/raw-gate.service.js';
import { ReportExportsService } from './services/report-exports.service.js';
import { ReportRespondentsService } from './services/report-respondents.service.js';
import { ReportCommentsService } from './services/report-comments.service.js';
import { ReportBreakdownService } from './services/report-breakdown.service.js';
import { ReportContextService } from './services/report-context.service.js';
import { ReportQuestionsService } from './services/report-questions.service.js';
import { ReportsService } from './services/reports.service.js';

@Module({
  imports: [AuthModule], // guard'lar ve PermissionsService (izin + kapsam)
  controllers: [ReportsController],
  providers: [
    ReleaseRepository,
    ReleaseService,
    ReportListRepository,
    ReportSummaryRepository,
    ReportQuestionsRepository,
    ReportContextService,
    ReportQuestionsService,
    ReportBreakdownRepository,
    ReportBreakdownService,
    ReportCommentsRepository,
    RawGateService,
    ReportCommentsService,
    ReportRespondentsRepository,
    ReportRespondentsService,
    ReportExportsRepository,
    ReportExportsService,
    ReportsService,
  ],
  // pano: aynı anket kümesi ve kilit · aksiyonlar (Faz 6): soru puanı aynı gizlilik kuralıyla
  exports: [
    ReleaseService,
    ReportListRepository,
    ReportBreakdownService,
    ReportContextService,
  ],
})
export class ReportsModule {}
