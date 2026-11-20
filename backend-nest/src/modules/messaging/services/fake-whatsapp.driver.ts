// Sahte WhatsApp sürücüsü (Faz 5 / 5.9): Meta sürücüsü (5.10) gelene dek mesaj "gönderilmiş" sayılır.
// Hata ÜRETMEZ; hata yolları testlerde kendi sürücüleriyle denenir.
// LOG_SMS=true ise şablon adı + değişkenler günlüğe düşer — yalnız geliştirmede.
import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type {
  WaGonderim,
  WaSonuc,
  WhatsappDriver,
} from '../messaging.types.js';

@Injectable()
export class FakeWhatsappDriver implements WhatsappDriver {
  readonly name = 'fake';
  private readonly log = new Logger('SahteWhatsApp');

  async send(m: WaGonderim): Promise<WaSonuc> {
    if (
      process.env.LOG_SMS === 'true' &&
      process.env.NODE_ENV !== 'production'
    ) {
      // Numaranın yalnız son 4 hanesi yazılır.
      this.log.log(
        `→ …${m.to.slice(-4)}: ${m.template.name}/${m.template.lang} [${m.params.join(' | ')}]`,
      );
    }
    return { providerMsgId: `fake-wa-${randomUUID()}` };
  }
}
