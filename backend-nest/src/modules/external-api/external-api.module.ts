// Dış API modülü (göç 066): kuruma özel API anahtarı, anahtarla çalışan /external uçları, Ayarlar'daki anahtar yönetimi.
//   api-keys.repository.ts / api-keys.service.ts / api-keys.controller.ts   anahtar yönetimi
//   api-key.guard.ts                                                        Bearer anahtar doğrulama + kapsam
//   external.controller.ts                                                  olay gönder, aksiyon durumu/aç
import { Module } from '@nestjs/common';
import { ActionsModule } from '../actions/actions.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { AutomationsModule } from '../automations/automations.module.js';
import { ApiKeyGuard, ExternalRateLimitGuard } from './api-key.guard.js';
import { ApiKeysController } from './api-keys.controller.js';
import { ApiKeysRepository } from './api-keys.repository.js';
import { ApiKeysService } from './api-keys.service.js';
import { ExternalController } from './external.controller.js';

@Module({
  imports: [AuthModule, ActionsModule, AutomationsModule],
  controllers: [ApiKeysController, ExternalController],
  providers: [ApiKeysRepository, ApiKeysService, ApiKeyGuard, ExternalRateLimitGuard],
  // Yöneticiler: pasife alma / adminliğin düşmesi anahtarları iptal eder.
  exports: [ApiKeysRepository],
})
export class ExternalApiModule {}
