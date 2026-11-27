// Genel Bakış modülü (Faz 4 / 4.10, K13).
//
// Dosya haritası:
//   lib/period.ts                          dönem, önceki dönem, hafta/ay kovaları, kohort toplamı — saf, testli
//   repositories/dashboard.repository.ts   gönderim sayıları (kapsamlı), aktif anket, yaklaşan, kural, bekleyen kullanıcı
//   services/dashboard.service.ts          7 kartın iş kuralları; anket kümesi ve kilit raporlarla aynı (K8)
//   controllers/dashboard.controller.ts    /dashboard …
import { MessagingModule } from '../messaging/messaging.module.js';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ReportsModule } from '../reports/reports.module.js';
import { SchedulerModule } from '../scheduler/scheduler.module.js';
import { DashboardController } from './controllers/dashboard.controller.js';
import { DashboardRepository } from './repositories/dashboard.repository.js';
import { DashboardService } from './services/dashboard.service.js';

@Module({
  // oturum + izin/kapsam; rapor listesi (kilit hesabı); kanal hesapları; zamanlayıcı durumu (Sistem kartı)
  imports: [AuthModule, ReportsModule, MessagingModule, SchedulerModule],
  controllers: [DashboardController],
  providers: [DashboardRepository, DashboardService],
})
export class DashboardModule {}
