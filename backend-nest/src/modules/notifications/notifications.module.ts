// Bildirim modülü (zil) — göç 050, tablo sys.notifications.
//   controllers/notifications.controller  GET /notifications, POST /notifications/read-all
//   services/notifications.service        ekleme (aksiyonlar), gönderim taraması (zamanlayıcı)
//   repositories/notifications.repository SQL
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { NotificationsController } from './controllers/notifications.controller.js';
import { NotificationsRepository } from './repositories/notifications.repository.js';
import { NotificationsService } from './services/notifications.service.js';

@Module({
  imports: [AuthModule],
  controllers: [NotificationsController],
  providers: [NotificationsRepository, NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
