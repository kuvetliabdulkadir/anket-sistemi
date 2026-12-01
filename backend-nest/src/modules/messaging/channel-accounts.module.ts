// Kanal hesapları (Faz 5 / 5.1): SMS / WhatsApp / e-posta sağlayıcı bilgileri, şifreli.
// Ayrı küçük modül çünkü hem mesajlaşma hem e-posta kullanır ve hiçbir modüle bağımlı değil:
// kimlik (auth) → e-posta → bu modül zinciri döngü kurmaz (mesajlaşma kişiler modülüne bağlı).
import { Module } from '@nestjs/common';
import { ChannelAccountRepository } from './repositories/channel-account.repository.js';
import { ChannelAccountService } from './services/channel-account.service.js';
import { WebhookAccountRepository } from './repositories/webhook-account.repository.js';
import { WebhookAccountService } from './services/webhook-account.service.js';

@Module({
  providers: [
    ChannelAccountRepository,
    ChannelAccountService,
    WebhookAccountRepository,
    WebhookAccountService,
  ],
  exports: [ChannelAccountService, WebhookAccountService],
})
export class ChannelAccountsModule {}
