// Otomatik gönderim modülü (Faz 3 / 3.11, plan K9): olay tetiklemeli kurallar.
// Olay kaynağı şimdilik Excel ile içe aktarma (ERP/CRM bağlantısı ertelendi).
//
// Dosya haritası:
//   lib/rule-rules.ts                          katalog, varsayılan, doğrulama, gönderim anı, çakışma
//   repositories/automations.repository.ts     kural SQL'i + olay sonucu hesabı (SONUC)
//   repositories/automation-activity.repository  olay kaydı, istatistik
//   services/automations.service.ts            kural yönetimi
//   services/automation-activity.service.ts    olay kaydı, istatistik, takip (Faz 4), test SMS'i
//   repositories/events.repository.ts          olaylar, kişi eşleme, tek kişilik gönderim planı
//   services/event-processor.service.ts        olay → kural: planla ya da sebebiyle atla
//   services/event-import.service.ts           Ayarlar → Olay içe aktarma (Excel satırları)
//   controllers/automations.controller.ts      /automations …
//   controllers/event-import.controller.ts     POST /settings/events/import
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { MessagingModule } from '../messaging/messaging.module.js';
import { PeopleModule } from '../people/people.module.js';
import { AutomationsController } from './controllers/automations.controller.js';
import { EventImportController } from './controllers/event-import.controller.js';
import { EventsRepository } from './repositories/events.repository.js';
import { EventImportService } from './services/event-import.service.js';
import { EventProcessorService } from './services/event-processor.service.js';
import { AutomationActivityRepository } from './repositories/automation-activity.repository.js';
import { AutomationsRepository } from './repositories/automations.repository.js';
import { AutomationActivityService } from './services/automation-activity.service.js';
import { AutomationsService } from './services/automations.service.js';

@Module({
  imports: [AuthModule, MessagingModule, PeopleModule],
  controllers: [AutomationsController, EventImportController],
  providers: [
    AutomationsRepository,
    AutomationActivityRepository,
    EventsRepository,
    AutomationsService,
    AutomationActivityService,
    EventProcessorService,
    EventImportService,
  ],
  exports: [AutomationsRepository],
})
export class AutomationsModule {}
