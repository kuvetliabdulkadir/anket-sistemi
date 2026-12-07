// Mesajlaşma modülü (Faz 3 / Adım 3.2): SMS sürücüsü, mesaj kuyruğu, davet linki.
// Uç (controller) yok; gönderim, zamanlayıcı ve doldurma modülleri bunu kullanır.
//
// Dosya haritası:
//   messaging.types.ts                     sürücü sözleşmesi, SMS_DRIVER anahtarı
//   lib/invite-link.ts, lib/sms-text.ts    saf yardımcılar (token, metin, deneme aralığı)
//   services/fake-sms.driver.ts            sahte sürücü
//   services/fake-whatsapp.driver.ts       sahte WhatsApp sürücüsü (5.9)
//   services/meta-whatsapp.driver.ts       Meta Cloud API sürücüsü (5.10a)
//   services/whatsapp-driver.builder.ts    hesaptan WhatsApp sürücüsü + izin listesi (5.10b)
//   services/whatsapp-router.service.ts    WHATSAPP_DRIVER: kurumun hesabıyla, önbellek (5.10b)
//   services/whatsapp-template-status...   şablon onay durumu Meta'dan (5.10c)
//   services/whatsapp-switch.service.ts    WhatsApp aç/kapa okuması (sys.settings, 5.9c)
//   lib/channel-choice.ts                  kişi başına kanal seçimi, SMS yedeği kuralı (5.9)
//   services/iletimerkezi.driver.ts        İleti Merkezi sürücüsü
//   services/sms-driver.factory.ts         izin listesi sarmalayıcısı (üretim dışı); eski .env seçimi
//   services/sms-balance.service.ts        bakiye: kurum başına 5 dk önbellek, pano + Ayarlar (5.4)
//   services/delivery-report.service.ts    iletildi raporu: zamanlayıcı sorar (5.5, göç 046)
//   services/sms-router.service.ts         SMS_DRIVER: kurumun hesabıyla gönderim, önbellek (5.3)
//   services/invite-token.service.ts       link anahtarı + adres
//   services/message-worker.service.ts     kuyruk işleyicisi
//   repositories/message-queue.repository  kuyruk SQL'i
//   channel-accounts.module.ts             kanal hesapları modülü (e-posta da kullanır, 5.7)
//   services/channel-account.service.ts    kanal hesapları: şifreli sağlayıcı bilgileri (Faz 5, K2)
//   repositories/channel-account.repository  kanal hesabı SQL'i (göç 045)
//   services/sms-driver.builder.ts         hesaptan (ya da .env'den) sürücü kurma + bakiye (5.2)
import { Module } from '@nestjs/common';
import { MailModule } from '../mail/mail.module.js';
import {
  UnsubscribeController,
  UnsubscribeRateLimitGuard,
} from './controllers/unsubscribe.controller.js';
import { UnsubscribeService } from './services/unsubscribe.service.js';
import { PeopleModule } from '../people/people.module.js';
import { SMS_DRIVER, WHATSAPP_DRIVER } from './messaging.types.js';
import { WhatsappDriverBuilder } from './services/whatsapp-driver.builder.js';
import { WhatsappRouter } from './services/whatsapp-router.service.js';
import { WhatsappTemplateStatusService } from './services/whatsapp-template-status.service.js';
import { WhatsappSwitchService } from './services/whatsapp-switch.service.js';
import { MessageQueueRepository } from './repositories/message-queue.repository.js';
import { MessageFieldsRepository } from './repositories/message-fields.repository.js';
import { ChannelAccountsModule } from './channel-accounts.module.js';
import { SmsDriverBuilder } from './services/sms-driver.builder.js';
import { InviteTokenService } from './services/invite-token.service.js';
import { MessageWorkerService } from './services/message-worker.service.js';
import { WhatsappStatusRepository } from './repositories/whatsapp-status.repository.js';
import { WhatsappStatusService } from './services/whatsapp-status.service.js';
import { WhatsappWebhookService } from './services/whatsapp-webhook.service.js';
import {
  WebhookRateLimitGuard,
  WhatsappWebhookController,
} from './controllers/whatsapp-webhook.controller.js';
import { DeliveryReportRepository } from './repositories/delivery-report.repository.js';
import { DeliveryReportService } from './services/delivery-report.service.js';
import { SmsBalanceService } from './services/sms-balance.service.js';
import { SmsRouter } from './services/sms-router.service.js';

@Module({
  // PeopleModule: telefonu açmak için PeopleCryptoService; kanal hesapları ayrı modülde (5.7)
  // MailModule: anket daveti e-posta kanalı (çok kanallı 3. adım)
  imports: [PeopleModule, ChannelAccountsModule, MailModule],
  // Abonelikten çık (e-posta daveti altındaki bağlantı; girişsiz)
  controllers: [UnsubscribeController, WhatsappWebhookController],
  providers: [
    WhatsappStatusRepository,
    WhatsappStatusService,
    WhatsappWebhookService,
    WebhookRateLimitGuard,
    UnsubscribeService,
    UnsubscribeRateLimitGuard,
    MessageQueueRepository,
    MessageFieldsRepository,
    SmsDriverBuilder,
    InviteTokenService,
    MessageWorkerService,
    // Sürücü her gönderimde kurumun Ayarlar → SMS hesabından (yoksa .env yedeği), 5.3
    SmsRouter,
    SmsBalanceService,
    DeliveryReportRepository,
    DeliveryReportService,
    { provide: SMS_DRIVER, useExisting: SmsRouter },
    // WhatsApp: kurumun Ayarlar → WhatsApp (Meta) hesabıyla; yoksa sahte (5.10b)
    WhatsappDriverBuilder,
    WhatsappRouter,
    WhatsappTemplateStatusService,
    { provide: WHATSAPP_DRIVER, useExisting: WhatsappRouter },
    WhatsappSwitchService,
  ],
  exports: [
    MessageFieldsRepository,
    InviteTokenService,
    MessageWorkerService,
    ChannelAccountsModule,
    SmsDriverBuilder,
    SmsRouter,
    SmsBalanceService,
    DeliveryReportService,
    SMS_DRIVER,
    WHATSAPP_DRIVER,
    WhatsappSwitchService,
    WhatsappDriverBuilder,
    WhatsappRouter,
    WhatsappTemplateStatusService,
  ],
})
export class MessagingModule {}
