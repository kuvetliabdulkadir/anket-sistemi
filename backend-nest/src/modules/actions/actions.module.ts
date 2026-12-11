// Aksiyon takibi modülü (Faz 6, plan K1–K8): anket sonucuna göre iyileştirme işi, sorumlu,
// durum, notlar, takipçiler. Tablolar act.* (010 + 048).
//
// Dosya haritası:
//   lib/action-rules.ts                    durum geçişi, gecikme, tarih, değişiklik farkı (saf)
//   repositories/actions.repository.ts     SQL; GÖRME KURALI tek yerde (gorunur)
//   services/actions.service.ts            yetki (yönetici / sorumlu / takipçi), doğrulama, işlem logu
//   lib/action-mail.ts                     atama / gecikme postası metinleri (saf)
//   services/action-notify.service.ts      atama postası, günlük gecikme postası (zamanlayıcı)
//   controllers/actions.controller.ts      /actions …
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { MailModule } from '../mail/mail.module.js';
import { PeopleModule } from '../people/people.module.js';
import { ReportsModule } from '../reports/reports.module.js';
import { ActionPublicController, ActionShareRateLimitGuard } from './controllers/action-public.controller.js';
import { ActionsController } from './controllers/actions.controller.js';
import { ActionShareRepository } from './repositories/action-share.repository.js';
import { ActionsRepository } from './repositories/actions.repository.js';
import { ActionNotifyService } from './services/action-notify.service.js';
import { ActionResponseService } from './services/action-response.service.js';
import { ActionScoreService } from './services/action-score.service.js';
import { ActionShareService } from './services/action-share.service.js';
import { ActionsService } from './services/actions.service.js';

@Module({
  // ReportsModule: başlangıç / sonuç puanı rapor hesabından (gizlilik aynı, 6.3)
  // MailModule: atama, gecikme ve doğrulama kodu postaları (6.4, 077)
  // PeopleModule: tekil aksiyon özetinde iletişim izni varsa telefon/e-posta çözme
  imports: [AuthModule, ReportsModule, MailModule, NotificationsModule, PeopleModule],
  controllers: [ActionsController, ActionPublicController],
  providers: [
    ActionsRepository,
    ActionShareRepository,
    ActionsService,
    ActionNotifyService,
    ActionResponseService,
    ActionScoreService,
    ActionShareService,
    ActionShareRateLimitGuard,
  ],
  // zamanlayıcı: gecikme postası turu
  exports: [ActionsService, ActionNotifyService, ActionShareService],
})
export class ActionsModule {}
