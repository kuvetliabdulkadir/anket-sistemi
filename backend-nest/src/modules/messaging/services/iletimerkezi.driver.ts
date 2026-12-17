// İleti Merkezi SMS sürücüsü (https://www.iletimerkezi.com/en/docs/api/send-sms).
//
// Kimlik: panelden alınan key + hash olduğu gibi gönderilir (Ayarlar → Güvenlik → API Erişimi);
// panelde "API erişimine izin ver" açık olmalı. Değerler ortamdan: ILETIMERKEZI_KEY, _HASH, _SENDER.
// İYS: anket daveti bilgilendirme mesajı sayılır → iys "0" (ILETIMERKEZI_IYS ile değiştirilebilir).
//
// Hata eşlemesi (response.status.code):
//   200 başarılı · 451 tekrar eden sipariş = zaten gönderilmiş, başarılı sayılır
//   452 / 466 hatalı numara → invalid_number (tekrar denenmez, kara listeye girer)
//   401 kimlik, 402 bakiye, 503 servis dışı, ağ hatası → geçici (tekrar denenir; bakiye yüklenince gider)
//   diğerleri (başlık, metin, İYS ayarı …) → operator_rejected (tekrar denenmez)
import { Logger } from '@nestjs/common';
import { parcaSayisi } from '../lib/sms-text.js';
import {
  SmsSendError,
  type SmsDriver,
  type SmsGonderim,
  type SmsSonuc,
} from '../messaging.types.js';

export const ILETIMERKEZI_TABAN = 'https://api.iletimerkezi.com/v1';
const ZAMAN_ASIMI_MS = 10_000;

export interface IletiMerkeziAyar {
  key: string;
  hash: string;
  sender: string;
  iys: '0' | '1';
  iysList?: 'BIREYSEL' | 'TACIR';
  /** API adresi (Ayarlar'dan; boşsa varsayılan). */
  taban?: string;
}

interface Yanit {
  response?: {
    status?: { code?: number | string; message?: string };
    order?: {
      id?: string;
      message?: { number?: string; status?: number | string }[];
    };
    balance?: { amount?: number; sms?: number };
  };
}

const GECICI = new Set([401, 402, 503]);
const HATALI_NUMARA = new Set([452, 466]);
/** Ayarlar ekranında gösterilen ayrıntı (tekrar denenir ama yönetici bilmeli). */
export const ILETIMERKEZI_HATA_KODU: Record<number, string> = {
  401: 'AUTH_FAILED',
  402: 'NO_BALANCE',
  503: 'PROVIDER_DOWN',
};

/** "+905551112233" → "905551112233" (API'nin beklediği biçim). */
export function apiNumarasi(normalize: string): string {
  return normalize.replace(/^\+/, '');
}

export class IletiMerkeziDriver implements SmsDriver {
  readonly name = 'iletimerkezi';
  private readonly log = new Logger('IletiMerkezi');

  constructor(
    private readonly ayar: IletiMerkeziAyar,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  private async istek(
    yol: string,
    govde: Record<string, unknown>,
  ): Promise<Yanit> {
    let res: Response;
    try {
      const taban = (this.ayar.taban || ILETIMERKEZI_TABAN).replace(/\/+$/, '');
      res = await this.fetchFn(`${taban}/${yol}/json`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          request: {
            authentication: { key: this.ayar.key, hash: this.ayar.hash },
            ...govde,
          },
        }),
        signal: AbortSignal.timeout(ZAMAN_ASIMI_MS),
      });
    } catch (e) {
      this.log.warn(`Bağlantı hatası: ${(e as Error).message}`);
      throw new SmsSendError('temporary', true);
    }
    // Gövde bir kez okunur: önce metin, sonra JSON. JSON değilse (HTML hata/IP engeli sayfası) nedeni günlüğe yaz.
    const metin = await res.text().catch(() => '');
    try {
      return JSON.parse(metin) as Yanit;
    } catch {
      this.log.warn(
        `JSON olmayan yanıt (HTTP ${res.status}): ${metin.replace(/\s+/g, ' ').slice(0, 200) || 'boş'}`,
      );
      throw new SmsSendError('temporary', true);
    }
  }

  async send(m: SmsGonderim): Promise<SmsSonuc> {
    const order: Record<string, unknown> = {
      sender: this.ayar.sender,
      iys: this.ayar.iys,
      message: { text: m.text, receipents: { number: [apiNumarasi(m.to)] } }, // "receipents": API'deki yazım
    };
    if (this.ayar.iys === '1') order.iysList = this.ayar.iysList ?? 'BIREYSEL';

    const y = await this.istek('send-sms', { order });
    const kod = Number(y.response?.status?.code);
    if (kod === 200 && y.response?.order?.id) {
      return {
        providerMsgId: String(y.response.order.id),
        segments: parcaSayisi(m.text),
      };
    }
    if (kod === 451) {
      // Aynı metin aynı numaraya kısa sürede ikinci kez: ilk istek gitmiş (işleyici sonucu yazamadan düşmüş).
      return { providerMsgId: `dup-${m.ref}`, segments: parcaSayisi(m.text) };
    }
    this.log.warn(
      `Gönderilemedi (${kod}): ${y.response?.status?.message ?? 'yanıt yok'}`,
    );
    if (HATALI_NUMARA.has(kod)) throw new SmsSendError('invalid_number', false);
    if (GECICI.has(kod) || !kod)
      throw new SmsSendError('temporary', true, ILETIMERKEZI_HATA_KODU[kod]);
    throw new SmsSendError('operator_rejected', false);
  }

  /**
   * İletildi raporu (Faz 5 / 5.5). Her siparişte tek numara olduğu için ilk mesajın durumu yeter.
   * Mesaj durum kodları (API belgesi): 110 gönderiliyor, 111 iletildi, 112 iletilemedi.
   * Gerçek hesapla 5.12'de teyit edilecek. Bilinmeyen kod / hata → null (sonra yeniden sorulur).
   */
  async report(orderId: string): Promise<'delivered' | 'failed' | null> {
    const y = await this.istek('get-report', {
      order: { id: orderId, page: 1, rowCount: 10 },
    });
    if (Number(y.response?.status?.code) !== 200) return null;
    const durum = Number(y.response?.order?.message?.[0]?.status);
    if (durum === 111) return 'delivered';
    if (durum === 112) return 'failed';
    return null;
  }

  /** Bakiye (kredi harcamaz) — bağlantıyı denemek için. */
  async balance(): Promise<{
    code: number;
    message: string;
    amount?: number;
    sms?: number;
  }> {
    const y = await this.istek('get-balance', {});
    return {
      code: Number(y.response?.status?.code),
      message: y.response?.status?.message ?? '',
      amount: y.response?.balance?.amount,
      sms: y.response?.balance?.sms,
    };
  }
}
