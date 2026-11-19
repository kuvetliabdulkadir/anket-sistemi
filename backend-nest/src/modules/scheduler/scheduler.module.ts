// Zamanlayıcı modülü (Faz 3 / Adım 3.3). Uç yok; dakikada bir tur atar.
//
// Dosya haritası:
//   services/scheduler.service.ts         tur sırası, setInterval, SCHEDULER_ENABLED
//   repositories/scheduler.repository.ts  başlat / kapat / hatırlatma SQL'i
import { Module } from '@nestjs/common';
import { MessagingModule } from '../messaging/messaging.module.js';
import { ReportsModule } from '../reports/reports.module.js';
import { SchedulerRepository } from './repositories/scheduler.repository.js';
import { SchedulerService } from './services/scheduler.service.js';

@Module({
  imports: [MessagingModule, ReportsModule], // ReportsModule: parti dağıtımı (Faz 4)
  providers: [SchedulerRepository, SchedulerService],
  exports: [SchedulerService],
})
export class SchedulerModule {}
