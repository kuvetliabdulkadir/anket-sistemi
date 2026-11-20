// SMS bakiyesi (Faz 5 / 5.4, K4). Sağlayıcıya kurum başına en çok 5 dakikada bir sorulur;
// sorgu aynı zamanda bağlantı denemesidir (kredi harcamaz). Sonuç kanal hesabına da yazılır
// (son başarı / hata kodu / bakiye), böylece Ayarlar ve pano aynı değeri görür.
// Bakiye vermeyen sürücüde (sahte) "desteklenmiyor" döner, pano "Bilinmiyor" der.
import { Injectable } from '@nestjs/common';
import { ChannelAccountService } from './channel-account.service.js';
import {
  SmsDriverBuilder,
  smsAyarlari,
  type SmsHesabi,
} from './sms-driver.builder.js';

export const BAKIYE_OMRU_MS = 5 * 60_000;

export interface BakiyeDurumu {
  /** sürücü bakiye sorgusunu destekliyor mu */
  supported: boolean;
  connected: boolean;
  balance: number | null;
  errorCode: string | null;
  /** Ayarlar'daki düşük bakiye eşiği (SMS adedi) */
  lowBalanceAt: number;
}

@Injectable()
export class SmsBalanceService {
  private readonly onbellek = new Map<
    string,
    { at: number; d: BakiyeDurumu }
  >();

  constructor(
    private readonly hesaplar: ChannelAccountService,
    private readonly builder: SmsDriverBuilder,
  ) {}

  /** Ayarlar kaydedilince: eski hesabın bakiyesi gösterilmesin. */
  unut(tenantId: string): void {
    this.onbellek.delete(tenantId);
  }

  /** `enEski` ms'den yeni sonuç varsa sağlayıcıya sorulmaz (0 = her zaman sor). */
  async oku(tenantId: string, enEski = BAKIYE_OMRU_MS): Promise<BakiyeDurumu> {
    const k = this.onbellek.get(tenantId);
    if (k && Date.now() - k.at < enEski) return k.d;

    const a = await this.hesaplar.acik(tenantId, 'sms');
    const h: SmsHesabi = a
      ? {
          provider: a.provider,
          settings: smsAyarlari(a.settings),
          secret: a.secret,
        }
      : this.builder.ortamHesabi();
    const { bakiye } = this.builder.kur(h);
    let d: BakiyeDurumu;
    if (!bakiye) {
      d = {
        supported: false,
        connected: true,
        balance: null,
        errorCode: null,
        lowBalanceAt: h.settings.lowBalanceAt,
      };
    } else {
      const s = await bakiye();
      d = {
        supported: true,
        connected: s.ok,
        balance: s.ok ? s.sms : null,
        errorCode: s.ok ? null : s.errorCode,
        lowBalanceAt: h.settings.lowBalanceAt,
      };
      if (a) {
        await this.hesaplar.durum(a.id, d.errorCode);
        if (d.balance !== null) await this.hesaplar.bakiye(a.id, d.balance);
      }
    }
    this.onbellek.set(tenantId, { at: Date.now(), d });
    return d;
  }

  /** Bakiye eşiğin altında mı (bakiye bilinmiyorsa hayır). */
  static dusuk(d: BakiyeDurumu): boolean {
    return d.balance !== null && d.balance < d.lowBalanceAt;
  }
}
