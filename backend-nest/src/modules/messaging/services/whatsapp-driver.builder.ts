// WhatsApp sürücüsü kurma (Faz 5 / 5.10b): kurumun Ayarlar → WhatsApp hesabından.
// Hesap yoksa ya da sağlayıcı "meta" değilse sahte sürücü.
// GÜVENLİK: üretim dışında gerçek WhatsApp yalnız SMS_ALLOWLIST'teki numaralara gider (SMS ile
// aynı liste); diğerleri sahte sürücüye düşer. Liste boşsa üretim dışında hiç gerçek mesaj gitmez.
// Testler bu sınıfı override eder (gerçek Meta'ya gidilmez).
import { Injectable, Logger } from '@nestjs/common';
import type {
  WaGonderim,
  WaSonuc,
  WhatsappDriver,
} from '../messaging.types.js';
import { FakeWhatsappDriver } from './fake-whatsapp.driver.js';
import { META_SURUM, MetaWhatsappDriver } from './meta-whatsapp.driver.js';
import { izinListesi } from './sms-driver.factory.js';

/** Hesabın açık (gizli olmayan) ayarları: dist.channel_accounts.settings. */
export interface WaAyarlari {
  phoneNumberId: string;
  apiVersion: string;
  /** WhatsApp Business hesap kimliği: şablon onay durumu sorgusu için (5.10c); boş olabilir. */
  wabaId: string;
}

export interface WaHesabi {
  provider: string;
  settings: WaAyarlari;
  /** Meta erişim anahtarı */
  secret: string;
}

export function waAyarlari(s: Record<string, unknown>): WaAyarlari {
  return {
    phoneNumberId: typeof s.phoneNumberId === 'string' ? s.phoneNumberId : '',
    apiVersion:
      typeof s.apiVersion === 'string' && s.apiVersion
        ? s.apiVersion
        : META_SURUM,
    wabaId: typeof s.wabaId === 'string' ? s.wabaId : '',
  };
}

/** Üretim dışı izin listesi sarmalayıcısı (SMS'teki IzinListesiDriver'ın WhatsApp karşılığı). */
class WaIzinListesiDriver implements WhatsappDriver {
  readonly name: string;
  constructor(
    private readonly gercek: WhatsappDriver,
    private readonly sahte: WhatsappDriver,
    private readonly liste: ReadonlySet<string>,
  ) {
    this.name = `${gercek.name}+izin-listesi`;
  }
  send(m: WaGonderim): Promise<WaSonuc> {
    return (this.liste.has(m.to) ? this.gercek : this.sahte).send(m);
  }
}

@Injectable()
export class WhatsappDriverBuilder {
  private readonly log = new Logger('WhatsAppSurucu');
  private readonly sahte = new FakeWhatsappDriver();

  /** Gönderim için: üretim dışında izin listesiyle sarılı. */
  kur(h: WaHesabi | null): WhatsappDriver {
    const meta = this.meta(h);
    if (!meta) return this.sahte;
    if (process.env.NODE_ENV === 'production') return meta;
    const liste = izinListesi(process.env.SMS_ALLOWLIST);
    if (!liste.size)
      this.log.warn(
        'SMS_ALLOWLIST boş: üretim dışında WhatsApp sahte sürücüye gider',
      );
    return new WaIzinListesiDriver(meta, this.sahte, liste);
  }

  /** Bağlantı denemesi için çıplak Meta sürücüsü; hesap meta değilse null. */
  meta(h: WaHesabi | null): MetaWhatsappDriver | null {
    if (!h || h.provider !== 'meta' || !h.settings.phoneNumberId) return null;
    return new MetaWhatsappDriver({
      phoneNumberId: h.settings.phoneNumberId,
      token: h.secret,
      surum: h.settings.apiVersion,
    });
  }
}
