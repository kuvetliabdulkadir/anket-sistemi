// Zamanlayıcı modülü (Faz 3 / Adım 3.3). Uç yok; dakikada bir tur atar.
//
// Dosya haritası:
//   services/scheduler.service.ts         tur sırası, setInterval, SCHEDULER_ENABLED
//   repositories/scheduler.repository.ts  başlat / kapat / hatırlatma SQL'i
import { Module } from '@nestjs/common';
import { ActionsModule } from '../actions/actions.module.js';
import { MessagingModule } from '../messaging/messaging.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { ReportsModule } from '../reports/reports.module.js';
import { SchedulerRepository } from './repositories/scheduler.repository.js';
import { SchedulerService } from './services/scheduler.service.js';

@Module({
  // ReportsModule: parti dağıtımı (Faz 4) · ActionsModule: gecikme postası (Faz 6) · Notifications: zil
  imports: [
    MessagingModule,
    ReportsModule,
    ActionsModule,
    NotificationsModule,
    SettingsModule,
  ],
  providers: [SchedulerRepository, SchedulerService],
  exports: [SchedulerService],
})
export class SchedulerModule {}
