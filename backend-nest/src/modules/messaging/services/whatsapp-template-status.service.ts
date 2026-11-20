// WhatsApp şablon onay durumu (Faz 5 / 5.10c): Meta'ya sorulur, elle işaretlenmez.
// Kurumun Meta hesabı ve WABA kimliği yoksa ya da Meta'ya ulaşılamazsa null (çağıran 'pending' yazar
// ya da eskisini korur). Gönderim yapmaz; izin listesi gerekmez.
import { Injectable } from '@nestjs/common';
import type { SablonOnayi } from './meta-whatsapp.driver.js';
import { ChannelAccountService } from './channel-account.service.js';
import {
  WhatsappDriverBuilder,
  waAyarlari,
} from './whatsapp-driver.builder.js';

@Injectable()
export class WhatsappTemplateStatusService {
  constructor(
    private readonly hesaplar: ChannelAccountService,
    private readonly builder: WhatsappDriverBuilder,
  ) {}

  async sor(
    tenantId: string,
    name: string,
    lang: string,
  ): Promise<SablonOnayi | null> {
    const a = await this.hesaplar.acik(tenantId, 'whatsapp');
    if (!a) return null;
    const ayar = waAyarlari(a.settings);
    if (!ayar.wabaId) return null;
    const meta = this.builder.meta({
      provider: a.provider,
      settings: ayar,
      secret: a.secret,
    });
    return meta ? meta.templateStatus(ayar.wabaId, name, lang) : null;
  }
}
