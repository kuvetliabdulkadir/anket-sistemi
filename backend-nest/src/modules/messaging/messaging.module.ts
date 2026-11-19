// Mesajlaşma modülü (Faz 3 / Adım 3.2): SMS sürücüsü, mesaj kuyruğu, davet linki.
// Uç (controller) yok; gönderim, zamanlayıcı ve doldurma modülleri bunu kullanır.
//
// Dosya haritası:
//   messaging.types.ts                     sürücü sözleşmesi, SMS_DRIVER anahtarı
//   lib/invite-link.ts, lib/sms-text.ts    saf yardımcılar (token, metin, deneme aralığı)
//   services/fake-sms.driver.ts            sahte sürücü (sağlayıcı gelene dek)
//   services/invite-token.service.ts       link anahtarı + adres
//   services/message-worker.service.ts     kuyruk işleyicisi
//   repositories/message-queue.repository  kuyruk SQL'i
import { Module } from '@nestjs/common';
import { PeopleModule } from '../people/people.module.js';
import { SMS_DRIVER } from './messaging.types.js';
import { MessageQueueRepository } from './repositories/message-queue.repository.js';
import { FakeSmsDriver } from './services/fake-sms.driver.js';
import { InviteTokenService } from './services/invite-token.service.js';
import { MessageWorkerService } from './services/message-worker.service.js';

@Module({
  imports: [PeopleModule], // telefonu açmak için PeopleCryptoService
  providers: [
    MessageQueueRepository,
    InviteTokenService,
    MessageWorkerService,
    // Gerçek sağlayıcı gelince yalnız bu satır değişir.
    { provide: SMS_DRIVER, useClass: FakeSmsDriver },
  ],
  exports: [InviteTokenService, MessageWorkerService, SMS_DRIVER],
})
export class MessagingModule {}
