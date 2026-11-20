// SMS sürücü sözleşmesi. Gerçek sağlayıcı (şirketten gelecek) bu arayüzü uygular;
// o gelene dek sahte sürücü (services/fake-sms.driver.ts) kullanılır (Faz 3 planı, K2).

/** Nest enjeksiyon anahtarı: testler kendi sürücüsünü buradan takar. */
export const SMS_DRIVER = Symbol('SMS_DRIVER');

export interface SmsGonderim {
  /** Normalize numara (+905…). */
  to: string;
  text: string;
  /** dist.messages.idem_key: sağlayıcı destekliyorsa çift gönderimi o tarafta da engeller. */
  ref: string;
  /** Hangi kurumun hesabıyla gidecek (Faz 5 / 5.3, SmsRouter). Yoksa .env yedeği. */
  tenantId?: string;
}

export interface SmsSonuc {
  providerMsgId: string;
  segments: number;
  /** Gönderen kanal hesabı (dist.channel_accounts.id); sahte / .env yedeğinde null. */
  accountId?: string | null;
}

/** Sözleşmedeki FailReason ile aynı adlar. */
export type SmsHataNedeni =
  'invalid_number' | 'operator_rejected' | 'temporary';

/** Sürücü hatası: tekrar denenebilir mi, sebebi ne. */
export class SmsSendError extends Error {
  constructor(
    readonly reason: SmsHataNedeni,
    readonly retryable: boolean,
    /** Ayarlar ekranına gösterilecek ayrıntı (AUTH_FAILED, NO_BALANCE …); yoksa sebepten türetilir. */
    readonly code?: string,
  ) {
    super(`SMS gönderilemedi: ${reason}`);
  }
}

export interface SmsDriver {
  readonly name: string;
  send(m: SmsGonderim): Promise<SmsSonuc>;
}

/** İşleyicinin bir turdaki sonucu. */
export interface KuyrukTuru {
  sent: number;
  failed: number;
  retried: number;
  dropped: number; // gönderilmeyecek hale gelen (gönderim durduruldu, anket dolduruldu)
}
