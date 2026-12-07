// Ayarlar modülü (Faz 1 kapanışı, madde 1.3.5).
// Faz 1'de Genel, Saklama ve Mesaj şablonları sekmeleri; Faz 5'te SMS (5.2).
// WhatsApp aç/kapa: controllers/whatsapp-settings.controller.ts (5.9c).
// SMS: controllers/sms-settings.controller.ts + services/sms-settings.service.ts (hesap ve sürücü messaging'de).
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { MailModule } from '../mail/mail.module.js';
import { MessagingModule } from '../messaging/messaging.module.js';
import { EmailSettingsController } from './controllers/email-settings.controller.js';
import { EmailSettingsService } from './services/email-settings.service.js';
import { WhatsappSettingsController } from './controllers/whatsapp-settings.controller.js';
import { WhatsappSettingsService } from './services/whatsapp-settings.service.js';
import { SmsSettingsController } from './controllers/sms-settings.controller.js';
import { SmsSettingsService } from './services/sms-settings.service.js';
import { SettingsController } from './controllers/settings.controller.js';
import { BrandingController } from './controllers/branding.controller.js';
import { SettingsRepository } from './repositories/settings.repository.js';
import { SettingsService } from './services/settings.service.js';
import { RetentionPurgeService } from './services/retention-purge.service.js';
import { PlaceholdersController } from './controllers/placeholders.controller.js';
import { BuiltinMessagesController } from './controllers/builtin-messages.controller.js';
import { BuiltinMessagesService } from './services/builtin-messages.service.js';
import { TemplatesController } from './controllers/templates.controller.js';
import { TemplatesRepository } from './repositories/templates.repository.js';
import { TemplatesService } from './services/templates.service.js';

@Module({
  imports: [AuthModule, MessagingModule, MailModule],
  controllers: [
    SettingsController,
    BrandingController, // girişsiz: kurum logosu
    TemplatesController,
    PlaceholdersController,
    BuiltinMessagesController,
    SmsSettingsController,
    EmailSettingsController,
    WhatsappSettingsController,
  ],
  providers: [
    SettingsService,
    SettingsRepository,
    TemplatesService,
    BuiltinMessagesService,
    TemplatesRepository,
    SmsSettingsService,
    EmailSettingsService,
    WhatsappSettingsService,
    RetentionPurgeService,
  ],
  // Zamanlayıcı: gece saklama temizliği
  exports: [RetentionPurgeService],
})
export class SettingsModule {}
