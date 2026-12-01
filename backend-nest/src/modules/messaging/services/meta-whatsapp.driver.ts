// Meta WhatsApp Cloud API sürücüsü (Faz 5 / 5.10, K5).
// Belge: developers.facebook.com/docs/whatsapp/cloud-api/reference/messages
//
// İstek: POST {taban}/{sürüm}/{telefonNumarasıKimliği}/messages, Bearer erişim anahtarı.
// Yalnız şablonlu mesaj (onaylı şablon + sıralı gövde değişkenleri). Numara "+" olmadan.
//
// Hata eşlemesi (error.code):
//   131026 teslim edilemez (birden çok sebep: WhatsApp'ta yok, eski sürüm …) → not_on_whatsapp
//          (geçici engel + sıradaki kanal; izin kapanmaz)
//   131050 kişi bu işletmenin pazarlama mesajlarını durdurdu → wa_blocked (bu mesaj başarısız,
//          sıradaki kanal; genel engel değil, izin kapanmaz)
//   132000–132069 şablon (yok, değişken sayısı, duraklatıldı, kapalı …) → template_rejected
//   190 anahtar, 131042 ödeme, hız sınırları, 5xx, ağ → geçici (tekrar denenir; kod Ayarlar'a)
//   131030 alıcı izinli listede değil (test hesabı), 368 / 131031 hesap engelli, diğerleri → operator_rejected
// Not: Meta çoğu teslim hatasını gönderimde değil sonradan durum bildirimiyle (webhook) verir;
// bu sürücü yalnız gönderim anındaki yanıtı eşler.
import { Logger } from '@nestjs/common';
import {
  WaSendError,
  type WaGonderim,
  type WaSonuc,
  type WhatsappDriver,
} from '../messaging.types.js';

export const META_TABAN = 'https://graph.facebook.com';
export const META_SURUM = 'v21.0';
const ZAMAN_ASIMI_MS = 10_000;

export interface MetaAyar {
  /** WhatsApp Business telefon numarası kimliği (Meta panelindeki "Phone number ID"). */
  phoneNumberId: string;
  /** Kalıcı (sistem kullanıcısı) ya da geçici erişim anahtarı. */
  token: string;
  /** Graph API sürümü; boşsa META_SURUM. */
  surum?: string;
  /** Deneme için farklı adres; boşsa META_TABAN. */
  taban?: string;
}

interface MetaHata {
  code?: number;
  error_subcode?: number;
  message?: string;
  fbtrace_id?: string;
}

interface Yanit {
  messages?: { id?: string; message_status?: string }[];
  error?: MetaHata;
  display_phone_number?: string;
  verified_name?: string;
  quality_rating?: string;
  data?: { name?: string; language?: string; status?: string }[];
}

/** not_found: ad + dil WABA'da yok (reddedilmedi, hiç oluşturulmamış ya da adı/dili farklı). */
export type SablonOnayi = 'approved' | 'pending' | 'rejected' | 'not_found';

/** Meta şablon durumu → message_templates.wa_approval. */
const ONAY: Record<string, SablonOnayi> = {
  APPROVED: 'approved',
  PENDING: 'pending',
  IN_APPEAL: 'pending',
  REJECTED: 'rejected',
  PAUSED: 'rejected',
  DISABLED: 'rejected',
  LIMIT_EXCEEDED: 'rejected',
};

const NOT_ON_WHATSAPP = new Set([131026]);
const ENGELLEDI = new Set([131050]);
const GECICI = new Set([
  1, 2, 4, 80007, 130429, 131000, 131016, 131048, 131056, 133004,
]);
/** Tekrar denenir ama yönetici bilmeli (Ayarlar ekranındaki son hata). */
export const META_HATA_KODU: Record<number, string> = {
  190: 'AUTH_FAILED',
  131042: 'NO_BALANCE',
  131030: 'RECIPIENT_NOT_ALLOWED',
  131031: 'ACCOUNT_LOCKED',
  368: 'ACCOUNT_LOCKED',
  133010: 'NUMBER_NOT_REGISTERED',
  10: 'PERMISSION',
  200: 'PERMISSION',
};
const AYAR_HATASI_GECICI = new Set([190, 131042]);

const sablonHatasi = (kod: number) => kod >= 132000 && kod <= 132069;

/**
 * Webhook'la sonradan gelen "gitmedi" bildiriminin sebebi (gönderim anındaki eşlemeyle aynı kodlar).
 * Tanınmayan kod 'undelivered': mesaj ulaşmadı, sıradaki kanal denenir.
 */
export function sonradanSebep(kod: number | null): string {
  if (kod !== null && NOT_ON_WHATSAPP.has(kod)) return 'not_on_whatsapp';
  if (kod !== null && ENGELLEDI.has(kod)) return 'wa_blocked';
  if (kod !== null && sablonHatasi(kod)) return 'template_rejected';
  return 'undelivered';
}

/** "+905551112233" → "905551112233". */
export const waNumarasi = (n: string) => n.replace(/^\+/, '');

export class MetaWhatsappDriver implements WhatsappDriver {
  readonly name = 'meta';
  private readonly log = new Logger('MetaWhatsApp');

  constructor(
    private readonly ayar: MetaAyar,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  private adres(yol: string): string {
    const taban = (this.ayar.taban || META_TABAN).replace(/\/+$/, '');
    return `${taban}/${this.ayar.surum || META_SURUM}/${yol}`;
  }

  private async istek(
    yol: string,
    govde?: Record<string, unknown>,
  ): Promise<{ status: number; y: Yanit }> {
    let res: Response;
    try {
      res = await this.fetchFn(this.adres(yol), {
        method: govde ? 'POST' : 'GET',
        headers: {
          Authorization: `Bearer ${this.ayar.token}`,
          ...(govde ? { 'Content-Type': 'application/json' } : {}),
        },
        body: govde ? JSON.stringify(govde) : undefined,
        signal: AbortSignal.timeout(ZAMAN_ASIMI_MS),
      });
    } catch (e) {
      this.log.warn(`Bağlantı hatası: ${(e as Error).message}`);
      throw new WaSendError('temporary', true);
    }
    let y: Yanit = {};
    try {
      y = ((await res.json()) as Yanit | null) ?? {};
    } catch {
      // 5xx'te gövde HTML olabilir; aşağıda durum koduna bakılır
    }
    return { status: res.status, y };
  }

  async send(m: WaGonderim): Promise<WaSonuc> {
    const { status, y } = await this.istek(
      `${this.ayar.phoneNumberId}/messages`,
      {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: waNumarasi(m.to),
        type: 'template',
        template: {
          name: m.template.name,
          language: { code: m.template.lang },
          ...(m.params.length
            ? {
                components: [
                  {
                    type: 'body',
                    parameters: m.params.map((text) => ({
                      type: 'text',
                      text,
                    })),
                  },
                ],
              }
            : {}),
        },
        // Durum bildiriminde geri gelir (iletildi/okundu eşlemesi için)
        biz_opaque_callback_data: m.ref,
      },
    );
    const id = y.messages?.[0]?.id;
    if (status >= 200 && status < 300 && id) return { providerMsgId: id };
    throw this.hata(status, y.error);
  }

  /** Gönderim yanıtındaki hatayı sebebe çevirir (test edilebilsin diye ayrı). */
  hata(status: number, e: MetaHata | undefined): WaSendError {
    const kod = Number(e?.code);
    this.log.warn(
      `Gönderilemedi (HTTP ${status}, kod ${kod || '-'}): ${e?.message ?? 'yanıt yok'}`,
    );
    if (NOT_ON_WHATSAPP.has(kod))
      return new WaSendError('not_on_whatsapp', false);
    if (ENGELLEDI.has(kod)) return new WaSendError('wa_blocked', false);
    if (sablonHatasi(kod)) return new WaSendError('template_rejected', false);
    if (GECICI.has(kod) || AYAR_HATASI_GECICI.has(kod))
      return new WaSendError('temporary', true, META_HATA_KODU[kod]);
    if (!kod && (status >= 500 || status === 0 || status === 429))
      return new WaSendError('temporary', true, 'PROVIDER_DOWN');
    return new WaSendError('operator_rejected', false, META_HATA_KODU[kod]);
  }

  /**
   * Şablonun Meta'daki onay durumu (5.10c): WhatsApp Business hesabının (WABA) şablonları
   * arasında ad + dil eşleşmesi. Meta'da yoksa not_found (gönderilemez); erişim hatasında null.
   */
  async templateStatus(
    wabaId: string,
    name: string,
    lang: string,
  ): Promise<SablonOnayi | null> {
    const { status, y } = await this.istek(
      `${wabaId}/message_templates?name=${encodeURIComponent(name)}&fields=name,language,status&limit=100`,
    );
    if (status < 200 || status >= 300 || !Array.isArray(y.data)) return null;
    const t = y.data.find((d) => d.name === name && d.language === lang);
    if (!t) return 'not_found';
    return ONAY[t.status ?? ''] ?? 'pending';
  }

  /** Bağlantı denemesi (mesaj göndermez): numaranın görünen adı ve kalite durumu. */
  async info(): Promise<
    | { ok: true; phone: string; name: string; quality: string | null }
    | { ok: false; code: string }
  > {
    const { status, y } = await this.istek(
      `${this.ayar.phoneNumberId}?fields=display_phone_number,verified_name,quality_rating`,
    );
    if (status >= 200 && status < 300 && y.display_phone_number) {
      return {
        ok: true,
        phone: y.display_phone_number,
        name: y.verified_name ?? '',
        quality: y.quality_rating ?? null,
      };
    }
    const kod = Number(y.error?.code);
    return {
      ok: false,
      code: META_HATA_KODU[kod] ?? (kod ? `META_${kod}` : 'PROVIDER_DOWN'),
    };
  }
}
