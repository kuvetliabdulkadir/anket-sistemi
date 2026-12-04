// Portal bağlantısı modülü: talep kuyruğu, sürücüler, ayar ve webhook uçları (göç 064).
//   portal-driver.ts / portal-drivers.ts   sürücü arayüzü; sahte (sandbox) ve genel HTTP sürücü
//   portal.service.ts                      ayarlar, kuyruk, zamanlayıcı turu, webhook kapanışı
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { SchedulerModule } from '../scheduler/scheduler.module.js';
import { PortalSettingsController, PortalWebhookController, PortalWebhookRateLimitGuard } from './portal.controller.js';
import { PortalRepository } from './portal.repository.js';
import { PortalService } from './portal.service.js';

@Module({
  imports: [AuthModule, SchedulerModule],
  controllers: [PortalSettingsController, PortalWebhookController],
  providers: [PortalRepository, PortalService, PortalWebhookRateLimitGuard],
  exports: [PortalService],
})
export class PortalModule {}
