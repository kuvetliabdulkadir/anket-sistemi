// Mesajlaşma modülü (Faz 3 / Adım 3.2): SMS sürücüsü, mesaj kuyruğu, davet linki.
// Uç (controller) yok; gönderim, zamanlayıcı ve doldurma modülleri bunu kullanır.
//
// Dosya haritası:
//   messaging.types.ts                     sürücü sözleşmesi, SMS_DRIVER anahtarı
//   lib/invite-link.ts, lib/sms-text.ts    saf yardımcılar (token, metin, deneme aralığı)
//   services/fake-sms.driver.ts            sahte sürücü
//   services/iletimerkezi.driver.ts        İleti Merkezi sürücüsü
//   services/sms-driver.factory.ts         izin listesi sarmalayıcısı (üretim dışı); eski .env seçimi
//   services/sms-balance.service.ts        bakiye: kurum başına 5 dk önbellek, pano + Ayarlar (5.4)
//   services/delivery-report.service.ts    iletildi raporu: zamanlayıcı sorar (5.5, göç 046)
//   services/sms-router.service.ts         SMS_DRIVER: kurumun hesabıyla gönderim, önbellek (5.3)
//   services/invite-token.service.ts       link anahtarı + adres
//   services/message-worker.service.ts     kuyruk işleyicisi
//   repositories/message-queue.repository  kuyruk SQL'i
//   services/channel-account.service.ts    kanal hesapları: şifreli sağlayıcı bilgileri (Faz 5, K2)
//   repositories/channel-account.repository  kanal hesabı SQL'i (göç 045)
//   services/sms-driver.builder.ts         hesaptan (ya da .env'den) sürücü kurma + bakiye (5.2)
import { Module } from '@nestjs/common';
import { PeopleModule } from '../people/people.module.js';
import { SMS_DRIVER } from './messaging.types.js';
import { ChannelAccountRepository } from './repositories/channel-account.repository.js';
import { MessageQueueRepository } from './repositories/message-queue.repository.js';
import { ChannelAccountService } from './services/channel-account.service.js';
import { SmsDriverBuilder } from './services/sms-driver.builder.js';
import { InviteTokenService } from './services/invite-token.service.js';
import { MessageWorkerService } from './services/message-worker.service.js';
import { DeliveryReportRepository } from './repositories/delivery-report.repository.js';
import { DeliveryReportService } from './services/delivery-report.service.js';
import { SmsBalanceService } from './services/sms-balance.service.js';
import { SmsRouter } from './services/sms-router.service.js';

@Module({
  imports: [PeopleModule], // telefonu açmak için PeopleCryptoService
  providers: [
    MessageQueueRepository,
    ChannelAccountRepository,
    ChannelAccountService,
    SmsDriverBuilder,
    InviteTokenService,
    MessageWorkerService,
    // Sürücü her gönderimde kurumun Ayarlar → SMS hesabından (yoksa .env yedeği), 5.3
    SmsRouter,
    SmsBalanceService,
    DeliveryReportRepository,
    DeliveryReportService,
    { provide: SMS_DRIVER, useExisting: SmsRouter },
  ],
  exports: [
    InviteTokenService,
    MessageWorkerService,
    ChannelAccountService,
    SmsDriverBuilder,
    SmsRouter,
    SmsBalanceService,
    DeliveryReportService,
    SMS_DRIVER,
  ],
})
export class MessagingModule {}
