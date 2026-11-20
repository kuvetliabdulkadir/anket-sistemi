// Mesajlaşma modülü (Faz 3 / Adım 3.2): SMS sürücüsü, mesaj kuyruğu, davet linki.
// Uç (controller) yok; gönderim, zamanlayıcı ve doldurma modülleri bunu kullanır.
//
// Dosya haritası:
//   messaging.types.ts                     sürücü sözleşmesi, SMS_DRIVER anahtarı
//   lib/invite-link.ts, lib/sms-text.ts    saf yardımcılar (token, metin, deneme aralığı)
//   services/fake-sms.driver.ts            sahte sürücü
//   services/iletimerkezi.driver.ts        İleti Merkezi sürücüsü
//   services/sms-driver.factory.ts         SMS_PROVIDER'a göre seçim + izin listesi (üretim dışı)
//   services/invite-token.service.ts       link anahtarı + adres
//   services/message-worker.service.ts     kuyruk işleyicisi
//   repositories/message-queue.repository  kuyruk SQL'i
//   services/channel-account.service.ts    kanal hesapları: şifreli sağlayıcı bilgileri (Faz 5, K2)
//   repositories/channel-account.repository  kanal hesabı SQL'i (göç 045)
//   services/sms-driver.builder.ts         hesaptan (ya da .env'den) sürücü kurma + bakiye (5.2)
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PeopleModule } from '../people/people.module.js';
import { SMS_DRIVER } from './messaging.types.js';
import { ChannelAccountRepository } from './repositories/channel-account.repository.js';
import { MessageQueueRepository } from './repositories/message-queue.repository.js';
import { ChannelAccountService } from './services/channel-account.service.js';
import { SmsDriverBuilder } from './services/sms-driver.builder.js';
import { InviteTokenService } from './services/invite-token.service.js';
import { MessageWorkerService } from './services/message-worker.service.js';
import { smsDriverFactory } from './services/sms-driver.factory.js';

@Module({
  imports: [PeopleModule], // telefonu açmak için PeopleCryptoService
  providers: [
    MessageQueueRepository,
    ChannelAccountRepository,
    ChannelAccountService,
    SmsDriverBuilder,
    InviteTokenService,
    MessageWorkerService,
    // Sürücü ortamdan seçilir (SMS_PROVIDER): sahte ya da İleti Merkezi.
    {
      provide: SMS_DRIVER,
      inject: [ConfigService],
      useFactory: smsDriverFactory,
    },
  ],
  exports: [
    InviteTokenService,
    MessageWorkerService,
    ChannelAccountService,
    SmsDriverBuilder,
    SMS_DRIVER,
  ],
})
export class MessagingModule {}
