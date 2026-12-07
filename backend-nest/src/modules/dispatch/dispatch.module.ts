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
//   lib/wave-view.ts                         özet, kilit, planlı hatırlatma, günlük katılım (saf)
//   repositories/wave-read.repository.ts     liste, detay, başarısızlar, alıcılar SQL'i
//   repositories/wave-actions.repository.ts  durdur, uzat, hatırlat, tekrar dene, iptal, sil SQL'i
//   services/waves.service.ts                Gönderimler ekranı kuralları
//   survey-dispatch.* (3 dosya)              /surveys/:id/extend, /close, /cancel-schedule, /remind
//   lib/recurrence-rules.ts                  tekrarlama takvimi (ay sonu, hafta, bitiş) — saf, testli
//   repositories/recurrences.repository.ts   dist.recurrences SQL'i (göç 049)
//   services/recurrence.service.ts           dönem üretimi (zamanlayıcı adımı) + yönetim
//   controllers/recurrences.controller.ts    /recurrences …
//   controllers/waves.controller.ts          GET /waves, /waves/:id/…  (WizardController'dan SONRA)
import { Module } from '@nestjs/common';
import { MailModule } from '../mail/mail.module.js';
import { RecurrencesController } from './controllers/recurrences.controller.js';
import { RecurrencesRepository } from './repositories/recurrences.repository.js';
import { RecurrenceService } from './services/recurrence.service.js';
import { RecurrenceNotifyService } from './services/recurrence-notify.service.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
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
import { WizardTestService } from './services/wizard-test.service.js';
import { WizardDraftService } from './services/wizard-draft.service.js';
import { WavesController } from './controllers/waves.controller.js';
import { WaveActionsRepository } from './repositories/wave-actions.repository.js';
import { WaveReadRepository } from './repositories/wave-read.repository.js';
import { WavesService } from './services/waves.service.js';
import { SurveyDispatchController } from './controllers/survey-dispatch.controller.js';
import { SurveyDispatchRepository } from './repositories/survey-dispatch.repository.js';
import { SurveyDispatchService } from './services/survey-dispatch.service.js';

@Module({
  imports: [
    AuthModule,
    GroupsModule,
    PeopleModule,
    MessagingModule,
    SchedulerModule,
    MailModule, // e-posta kanalı hazır mı, test e-postası (çok kanallı 6. adım)
    NotificationsModule, // tekrarlama bildirimleri (zil)
  ],
  // Sıra önemli: /waves/wizard ve /waves/drafts/:id, /waves/:id'den önce eşleşmeli.
  controllers: [
    AudienceController,
    WizardController,
    WavesController,
    SurveyDispatchController,
    RecurrencesController,
  ],
  providers: [
    AudienceRepository,
    AudienceService,
    WavesRepository,
    WizardService,
    WizardTestService,
    WizardDraftService,
    IdempotencyService,
    WaveReadRepository,
    WaveActionsRepository,
    WavesService,
    SurveyDispatchRepository,
    SurveyDispatchService,
    // Faz 6 / 6.6: tekrarlayan gönderim (zamanlayıcıya açılışta kaydolur)
    RecurrencesRepository,
    RecurrenceService,
    RecurrenceNotifyService,
  ],
  exports: [AudienceService, WavesRepository],
})
export class DispatchModule {}
