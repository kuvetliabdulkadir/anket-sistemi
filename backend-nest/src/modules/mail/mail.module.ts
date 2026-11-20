// E-posta modülü (Faz 5 / 5.7, K8): parola kurma / sıfırlama ve yönetici daveti e-postası.
// Uç yok (ayar uçları settings modülünde). Kimlik modülü bunu kullanır; döngü olmasın diye
// yalnız kanal hesaplarına bağlı (mesajlaşma modülüne değil).
//
// Dosya haritası:
//   mail.types.ts               sürücü sözleşmesi, hata kodları
//   lib/mail-text.ts            davet / sıfırlama / test metinleri (saf, testli)
//   services/mail-drivers.ts    SMTP (nodemailer), sahte, izin listesi (üretim dışı)
//   services/mail.service.ts    kurumun SMTP hesabıyla gönderim (+ MailDriverBuilder)
import { Module } from '@nestjs/common';
import { ChannelAccountsModule } from '../messaging/channel-accounts.module.js';
import { MailDriverBuilder, MailService } from './services/mail.service.js';

@Module({
  imports: [ChannelAccountsModule],
  providers: [MailDriverBuilder, MailService],
  exports: [MailService, MailDriverBuilder, ChannelAccountsModule],
})
export class MailModule {}
