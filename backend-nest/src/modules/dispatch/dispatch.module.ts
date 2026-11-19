// Gönderim modülü (Faz 3): kitle (3.4), sihirbaz ve gönderimler (3.5–3.6).
//
// Dosya haritası:
//   dispatch.types.ts                        sözleşme tipleri
//   lib/audience.ts                          kitle birleştirme + önizleme (saf)
//   repositories/audience.repository.ts      kaynak SQL'i (birim, bayi, grup, kişi, herkes)
//   services/audience.service.ts             kapsam, arama, önizleme, resolve()
//   controllers/audience.controller.ts       /audience/scope, /people, /preview
//   lib/wave-rules.ts                        gönderim kuralları (tarih, hatırlatma, metin, eşik)
//   repositories/waves.repository.ts         gönderim + davet + taslak + test mesajı SQL'i
//   services/wizard.service.ts               sihirbaz: meta, oluştur, taslak, test SMS'i
//   controllers/wizard.controller.ts         /waves/wizard, POST /waves, /waves/drafts, /waves/test
import { Module } from '@nestjs/common';
import { IdempotencyService } from '../../common/http/idempotency.js';
import { AuthModule } from '../auth/auth.module.js';
import { GroupsModule } from '../groups/groups.module.js';
import { MessagingModule } from '../messaging/messaging.module.js';
import { PeopleModule } from '../people/people.module.js';
import { SchedulerModule } from '../scheduler/scheduler.module.js';
import { AudienceController } from './controllers/audience.controller.js';
import { AudienceRepository } from './repositories/audience.repository.js';
import { AudienceService } from './services/audience.service.js';
import { WizardController } from './controllers/wizard.controller.js';
import { WavesRepository } from './repositories/waves.repository.js';
import { WizardService } from './services/wizard.service.js';

@Module({
  imports: [
    AuthModule,
    GroupsModule,
    PeopleModule,
    MessagingModule,
    SchedulerModule,
  ],
  controllers: [AudienceController, WizardController],
  providers: [
    AudienceRepository,
    AudienceService,
    WavesRepository,
    WizardService,
    IdempotencyService,
  ],
  exports: [AudienceService],
})
export class DispatchModule {}
