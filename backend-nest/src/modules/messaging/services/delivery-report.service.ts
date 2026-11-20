// İletildi raporu (Faz 5 / 5.5, K3): sunucu sağlayıcıya sorar, webhook kullanılmaz (şirket içi
// sunucu dışarıdan erişilemeyebilir). Zamanlayıcı her turda çağırır.
//
// Mesaj gönderildiği hesapla sorulur. Hesap o arada değiştiyse (yeni sağlayıcı / anahtar) eski
// mesaj sorulamaz: "gönderildi" olarak kalır. Sahte sürücüyle gidenler hiç sorulmaz.
import { Injectable } from '@nestjs/common';
import {
  DeliveryReportRepository,
  type RaporMesaji,
} from '../repositories/delivery-report.repository.js';
import { ChannelAccountService } from './channel-account.service.js';
import { SmsDriverBuilder, smsAyarlari } from './sms-driver.builder.js';

export interface RaporTuru {
  asked: number;
  delivered: number;
  undelivered: number;
}

@Injectable()
export class DeliveryReportService {
  constructor(
    private readonly repo: DeliveryReportRepository,
    private readonly hesaplar: ChannelAccountService,
    private readonly builder: SmsDriverBuilder,
  ) {}

  /** Bir tur: en çok `adet` mesaj. `kiraci` yalnız testlerde. */
  async tur(adet = 100, kiraci: string | null = null): Promise<RaporTuru> {
    const t: RaporTuru = { asked: 0, delivered: 0, undelivered: 0 };
    const mesajlar = await this.repo.al(adet, kiraci);
    const kuruma = new Map<string, RaporMesaji[]>();
    for (const m of mesajlar) {
      kuruma.set(m.tenant_id, [...(kuruma.get(m.tenant_id) ?? []), m]);
    }
    for (const [tenantId, liste] of kuruma) {
      const a = await this.hesaplar.acik(tenantId, 'sms');
      if (!a) continue;
      const { rapor } = this.builder.kur({
        provider: a.provider,
        settings: smsAyarlari(a.settings),
        secret: a.secret,
      });
      if (!rapor) continue;
      for (const m of liste) {
        if (m.account_id !== a.id) continue; // başka hesapla gitmiş
        t.asked++;
        const durum = await rapor(m.provider_msg_id);
        if (!durum) continue;
        await this.repo.yaz(m, durum);
        if (durum === 'delivered') t.delivered++;
        else t.undelivered++;
      }
    }
    return t;
  }
}
