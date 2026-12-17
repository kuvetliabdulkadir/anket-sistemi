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
//   controllers/event-types.controller.ts      /settings/event-types (kuruma özel olay türleri)
//   services/event-types.service.ts            özel tür listele/ekle/adlandır/sil; repositories/event-types.repository.ts
//   controllers/event-fields.controller.ts    /settings/event-fields (olay alanı kayıt defteri, göç 061)
//   lib/event-types.ts                         tür adı eşleştirme (fold), kod üretimi
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { DispatchModule } from '../dispatch/dispatch.module.js';
import { MailModule } from '../mail/mail.module.js';
import { MessagingModule } from '../messaging/messaging.module.js';
import { PeopleModule } from '../people/people.module.js';
import { UnitsModule } from '../units/units.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { AutomationsController } from './controllers/automations.controller.js';
import { EventImportController } from './controllers/event-import.controller.js';
import { PortalModule } from '../portal/portal.module.js';
import { ActionsModule } from '../actions/actions.module.js';
import { AutoActionsController } from './controllers/auto-actions.controller.js';
import { AutoActionsService } from './services/auto-actions.service.js';
import { ActionRulesController } from './controllers/action-rules.controller.js';
import { ActionRulesRepository } from './repositories/action-rules.repository.js';
import { ActionTriggerService } from './services/action-trigger.service.js';
import { ReportTriggerService } from './services/report-trigger.service.js';
import { SchedulerModule } from '../scheduler/scheduler.module.js';
import { ReportsModule } from '../reports/reports.module.js';
import { ActionRulesService } from './services/action-rules.service.js';
import { EventFieldsController } from './controllers/event-fields.controller.js';
import { EventFieldsRepository } from './repositories/event-fields.repository.js';
import { EventFieldsService } from './services/event-fields.service.js';
import { EventTypesController } from './controllers/event-types.controller.js';
import { EventTypesRepository } from './repositories/event-types.repository.js';
import { EventTypesService } from './services/event-types.service.js';
import { EventsRepository } from './repositories/events.repository.js';
import { EventImportService } from './services/event-import.service.js';
import { EventProcessorService } from './services/event-processor.service.js';
import { AutomationActivityRepository } from './repositories/automation-activity.repository.js';
import { AutomationsRepository } from './repositories/automations.repository.js';
import { AutomationActivityService } from './services/automation-activity.service.js';
import { AutomationsService } from './services/automations.service.js';

@Module({
  imports: [
    NotificationsModule, // K12: duraklatılan kural için zil
    ActionsModule,
    PortalModule,
    ReportsModule,
    SchedulerModule,
    AuthModule,
    DispatchModule,
    MailModule,
    MessagingModule,
    PeopleModule,
    UnitsModule,
  ],
  controllers: [
    AutomationsController,
    EventImportController,
    EventTypesController,
    EventFieldsController,
    ActionRulesController,
    AutoActionsController,
  ],
  providers: [
    AutomationsRepository,
    AutomationActivityRepository,
    EventsRepository,
    EventTypesRepository,
    EventFieldsRepository,
    ActionRulesRepository,
    ActionRulesService,
    AutoActionsService,
    ActionTriggerService,
    ReportTriggerService,
    EventFieldsService,
    EventTypesService,
    AutomationsService,
    AutomationActivityService,
    EventProcessorService,
    EventImportService,
  ],
  exports: [AutomationsRepository, ActionRulesRepository, ActionTriggerService, EventImportService],
})
export class AutomationsModule {}
