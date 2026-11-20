// SMS yönlendirici (Faz 5 / 5.3): her gönderim, mesajın kurumunun Ayarlar → SMS hesabıyla gider.
// SMS_DRIVER bu sınıftır; kuyruk, OTP, sihirbaz ve otomasyon test SMS'i değişmeden bunu kullanır.
//
// Kurulan sürücü kurum başına kısa süre (60 sn) önbellekte; Ayarlar'da kaydedince hemen silinir
// (unut), yani yeni sağlayıcı / anahtar yeniden başlatmadan devreye girer.
// Hesap yoksa .env yedeği (Faz 3 yapılandırması), o da yoksa sahte sürücü.
// Güvenlik aynı: üretim dışında gerçek SMS yalnız SMS_ALLOWLIST'e (SmsDriverBuilder).
import { Injectable, Logger } from '@nestjs/common';
import type { SmsDriver, SmsGonderim, SmsSonuc } from '../messaging.types.js';
import { ChannelAccountService } from './channel-account.service.js';
import {
  SmsDriverBuilder,
  smsAyarlari,
  type KurulanSurucu,
} from './sms-driver.builder.js';

const OMUR_MS = 60_000;

interface Kayit {
  at: number;
  kurulan: KurulanSurucu;
  /** dist.channel_accounts.id; .env yedeği / sahte ise null */
  accountId: string | null;
}

@Injectable()
export class SmsRouter implements SmsDriver {
  readonly name = 'hesap';
  private readonly log = new Logger('SmsYonlendirici');
  private readonly onbellek = new Map<string, Kayit>();
  private ortam?: Kayit;

  constructor(
    private readonly hesaplar: ChannelAccountService,
    private readonly builder: SmsDriverBuilder,
  ) {}

  /** Ayarlar kaydedilince çağrılır: sonraki gönderim yeni hesapla kurulur. */
  unut(tenantId: string): void {
    this.onbellek.delete(tenantId);
  }

  private ortamKaydi(): Kayit {
    this.ortam ??= {
      at: 0,
      kurulan: this.builder.kur(this.builder.ortamHesabi()),
      accountId: null,
    };
    return this.ortam;
  }

  private async cozumle(tenantId: string | undefined): Promise<Kayit> {
    if (!tenantId) return this.ortamKaydi();
    const k = this.onbellek.get(tenantId);
    if (k && Date.now() - k.at < OMUR_MS) return k;
    const a = await this.hesaplar.acik(tenantId, 'sms');
    const yeni: Kayit = a
      ? {
          at: Date.now(),
          kurulan: this.builder.kur({
            provider: a.provider,
            settings: smsAyarlari(a.settings),
            secret: a.secret,
          }),
          accountId: a.provider === 'log' ? null : a.id,
        }
      : { ...this.ortamKaydi(), at: Date.now() };
    if (!k || k.accountId !== yeni.accountId) {
      this.log.log(`Kurum ${tenantId}: ${a ? a.provider : 'ortam yedeği'}`);
    }
    this.onbellek.set(tenantId, yeni);
    return yeni;
  }

  async send(m: SmsGonderim): Promise<SmsSonuc> {
    const k = await this.cozumle(m.tenantId);
    const s = await k.kurulan.surucu.send(m);
    return { ...s, accountId: k.accountId };
  }
}
