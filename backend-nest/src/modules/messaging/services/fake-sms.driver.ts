// Sahte SMS sürücüsü: sağlayıcı yokken mesaj "gönderilmiş" sayılır (Faz 3 planı, K2).
// Rastgele hata ÜRETMEZ (tanıtımdaki sahte operatör reddi gerçeğe taşınmadı).
// LOG_SMS=true ise metin (link dahil) günlüğe düşer — yalnız geliştirmede.
import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { parcaSayisi } from '../lib/sms-text.js';
import type { SmsDriver, SmsGonderim, SmsSonuc } from '../messaging.types.js';

@Injectable()
export class FakeSmsDriver implements SmsDriver {
  readonly name = 'fake';
  private readonly log = new Logger('SahteSMS');

  async send(m: SmsGonderim): Promise<SmsSonuc> {
    if (
      process.env.LOG_SMS === 'true' &&
      process.env.NODE_ENV !== 'production'
    ) {
      // Numaranın yalnız son 4 hanesi yazılır.
      this.log.log(`→ …${m.to.slice(-4)}: ${m.text}`);
    }
    return {
      providerMsgId: `fake-${randomUUID()}`,
      segments: parcaSayisi(m.text),
    };
  }
}
