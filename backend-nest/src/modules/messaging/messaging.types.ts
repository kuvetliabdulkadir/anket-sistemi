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

// --- WhatsApp (Faz 5 / 5.9) ---
// WhatsApp serbest metin göndermez: Meta'da onaylı şablon + sıralı değişkenler.

/** Nest enjeksiyon anahtarı: WhatsApp sürücüsü (5.9 sahte, 5.10 Meta). */
export const WHATSAPP_DRIVER = Symbol('WHATSAPP_DRIVER');

export interface WaGonderim {
  /** Normalize numara (+905…). */
  to: string;
  /** Meta'daki şablon adı ve dili (message_templates.wa_template_name / wa_lang). */
  template: { name: string; lang: string };
  /** Şablonun {{1}}, {{2}} … değişkenleri sırasıyla (ad, link …). */
  params: string[];
  ref: string;
  tenantId?: string;
}

export interface WaSonuc {
  providerMsgId: string;
  accountId?: string | null;
}

/** not_on_whatsapp: numara WhatsApp kullanmıyor → kural izin veriyorsa SMS'e düşülür. */
export type WaHataNedeni =
  | 'not_on_whatsapp'
  /** kişi bu işletmenin pazarlama mesajlarını durdurdu (131050): mesaj başarısız, izin kapanmaz */
  | 'wa_blocked'
  | 'invalid_number'
  | 'template_rejected'
  | 'operator_rejected'
  | 'temporary';

export class WaSendError extends Error {
  constructor(
    readonly reason: WaHataNedeni,
    readonly retryable: boolean,
    readonly code?: string,
  ) {
    super(`WhatsApp gönderilemedi: ${reason}`);
  }
}

export interface WhatsappDriver {
  readonly name: string;
  send(m: WaGonderim): Promise<WaSonuc>;
}

/** İşleyicinin bir turdaki sonucu. */
export interface KuyrukTuru {
  sent: number;
  failed: number;
  retried: number;
  dropped: number; // gönderilmeyecek hale gelen (gönderim durduruldu, anket dolduruldu)
}
