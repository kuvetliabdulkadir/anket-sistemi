// WhatsApp webhook'u (30 Kasım plan, 3. adım): Meta'nın doğrulama isteği ve bildirimleri.
//
// Sıra: ham gövdenin imzası numaranın hesabındaki uygulama anahtarıyla doğrulanır → bildirim
// işlenir (durum yazılır, gerekirse sıradaki kanal) → ancak sonra 200 döner. İşlerken hata olursa
// 500 döner ve Meta yeniden dener; işleyiş tekrar ve sıra dışı bildirime dayanıklıdır (4. adım).
// Gelen mesaj metni ve sırlar günlüğe yazılmaz.
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ApiError } from '../../../common/http/api-error.js';
import { imzaGecerli, parcalar } from '../lib/meta-webhook.js';
import { WebhookAccountService, type WebhookHesabi } from './webhook-account.service.js';
import { WhatsappStatusService } from './whatsapp-status.service.js';

@Injectable()
export class WhatsappWebhookService {
  private readonly log = new Logger('WhatsappWebhook');

  constructor(
    private readonly hesaplar: WebhookAccountService,
    private readonly durum: WhatsappStatusService,
  ) {}

  /** GET: Meta adresi eklerken kodu sorar; kod bir hesabınkiyle aynıysa challenge geri verilir. */
  async dogrula(mode: unknown, kod: unknown, challenge: unknown): Promise<string> {
    if (
      mode === 'subscribe' &&
      typeof kod === 'string' &&
      kod &&
      typeof challenge === 'string' &&
      (await this.hesaplar.kodVarMi(kod))
    )
      return challenge;
    throw new ApiError(HttpStatus.FORBIDDEN, 'WEBHOOK_VERIFY_FAILED');
  }

  /** POST: bildirim. Döner: işlenen durum + gelen mesaj sayısı (testler için). */
  async al(ham: Buffer | undefined, imza: string | undefined): Promise<{ durum: number; gelen: number }> {
    if (!ham?.length) throw new ApiError(HttpStatus.BAD_REQUEST, 'WEBHOOK_BODY');
    let govde: unknown;
    try {
      govde = JSON.parse(ham.toString('utf8'));
    } catch {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'WEBHOOK_BODY');
    }

    // Önce hepsinin imzası: biri bile tutmazsa hiçbiri işlenmez
    const isler: { hesap: WebhookHesabi; parca: ReturnType<typeof parcalar>[number] }[] = [];
    for (const parca of parcalar(govde)) {
      const hesap = await this.hesaplar.numaradan(parca.phoneNumberId);
      if (!hesap) continue; // bizim numaramız değil
      if (!hesap.appSecret || !imzaGecerli(ham, imza, hesap.appSecret)) {
        this.log.warn(`İmzası tutmayan bildirim reddedildi (hesap ${hesap.id})`);
        throw new ApiError(HttpStatus.FORBIDDEN, 'WEBHOOK_SIGNATURE');
      }
      isler.push({ hesap, parca });
    }

    let durum = 0;
    let gelen = 0;
    for (const { hesap, parca } of isler) {
      for (const d of parca.durumlar) if (await this.durum.durumYaz(hesap, d)) durum++;
      for (const g of parca.gelenler) if (await this.durum.gelenMesaj(hesap, g)) gelen++;
      await this.hesaplar.bildirimGeldi(hesap.id);
    }
    return { durum, gelen };
  }
}
