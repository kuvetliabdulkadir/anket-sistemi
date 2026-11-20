// SMS sürücüsünü hesaptan kurar (Faz 5 / 5.2, K1, K2).
// Hesap Ayarlar → SMS'ten (dist.channel_accounts); yoksa .env yedeği (SMS_PROVIDER, ILETIMERKEZI_*).
// Testler bu sınıfı değiştirip gerçek sağlayıcıya hiç gitmez.
//
// GÜVENLİK: üretim dışında gerçek SMS yalnız SMS_ALLOWLIST'teki numaralara gider (sms-driver.factory).
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { SmsDriver } from '../messaging.types.js';
import { FakeSmsDriver } from './fake-sms.driver.js';
import {
  ILETIMERKEZI_HATA_KODU,
  ILETIMERKEZI_TABAN,
  IletiMerkeziDriver,
} from './iletimerkezi.driver.js';
import { IzinListesiDriver, izinListesi } from './sms-driver.factory.js';

/** Koddaki sürücüler. Sözleşme: SmsDriver (frontend/packages/api/src/settings.ts). */
export const SMS_SURUCULERI = [
  { id: 'iletimerkezi', name: 'İleti Merkezi', balance: true },
  { id: 'log', name: 'Sahte sürücü (log)', balance: false },
] as const;
export type SmsSurucuKimligi = (typeof SMS_SURUCULERI)[number]['id'];

/** Ayarlar'daki açık alanlar (gizli değer ayrı). */
export interface SmsAyarlari {
  apiUrl: string;
  username: string; // İleti Merkezi: API anahtarı (key)
  sender: string;
  lowBalanceAt: number;
}

/** Sürücü kurmak için gereken her şey (hesaptan ya da .env'den). */
/** jsonb ayarlarını güvenle okur. */
export function smsAyarlari(v: Record<string, unknown>): SmsAyarlari {
  return {
    apiUrl: String(v.apiUrl ?? ''),
    username: String(v.username ?? ''),
    sender: String(v.sender ?? ''),
    lowBalanceAt: Number(v.lowBalanceAt ?? 0),
  };
}

export interface SmsHesabi {
  provider: string;
  settings: SmsAyarlari;
  secret: string; // İleti Merkezi: hash
}

export type BakiyeSonucu =
  { ok: true; sms: number | null } | { ok: false; errorCode: string };

export interface KurulanSurucu {
  surucu: SmsDriver;
  /** Sağlayıcı destekliyorsa bakiye sorgusu (bağlantı denemesi de budur; kredi harcamaz). */
  bakiye: (() => Promise<BakiyeSonucu>) | null;
  /** İletildi raporu (5.5): sağlayıcının mesaj kimliğiyle; sonuç belli değilse null. */
  rapor:
    ((providerMsgId: string) => Promise<'delivered' | 'failed' | null>) | null;
}

@Injectable()
export class SmsDriverBuilder {
  constructor(private readonly cfg: ConfigService) {}

  /** Ayarlar'da hesap yoksa .env'deki eski yapılandırma (Faz 3); o da yoksa sahte. */
  ortamHesabi(): SmsHesabi {
    const saglayici = (this.cfg.get<string>('SMS_PROVIDER') ?? '')
      .trim()
      .toLowerCase();
    if (saglayici === 'iletimerkezi') {
      return {
        provider: 'iletimerkezi',
        settings: {
          apiUrl: ILETIMERKEZI_TABAN,
          username: this.cfg.get<string>('ILETIMERKEZI_KEY') ?? '',
          sender: this.cfg.get<string>('ILETIMERKEZI_SENDER') ?? '',
          lowBalanceAt: 0,
        },
        secret: this.cfg.get<string>('ILETIMERKEZI_HASH') ?? '',
      };
    }
    return {
      provider: 'log',
      settings: { apiUrl: '', username: '', sender: 'ANKET', lowBalanceAt: 0 },
      secret: '',
    };
  }

  kur(h: SmsHesabi): KurulanSurucu {
    if (h.provider !== 'iletimerkezi') {
      return { surucu: new FakeSmsDriver(), bakiye: null, rapor: null };
    }
    const gercek = new IletiMerkeziDriver({
      key: h.settings.username,
      hash: h.secret,
      sender: h.settings.sender,
      iys: this.cfg.get<string>('ILETIMERKEZI_IYS') === '1' ? '1' : '0',
      iysList:
        this.cfg.get<string>('ILETIMERKEZI_IYS_LIST') === 'TACIR'
          ? 'TACIR'
          : 'BIREYSEL',
      taban: h.settings.apiUrl,
    });
    const bakiye = async (): Promise<BakiyeSonucu> => {
      try {
        const y = await gercek.balance();
        if (y.code === 200) return { ok: true, sms: y.sms ?? null };
        return {
          ok: false,
          errorCode:
            ILETIMERKEZI_HATA_KODU[y.code] ?? `PROVIDER_${y.code || 'ERROR'}`,
        };
      } catch {
        return { ok: false, errorCode: 'PROVIDER_DOWN' };
      }
    };
    const surucu =
      process.env.NODE_ENV === 'production'
        ? gercek
        : new IzinListesiDriver(
            gercek,
            new FakeSmsDriver(),
            izinListesi(this.cfg.get<string>('SMS_ALLOWLIST')),
          );
    const rapor = async (id: string) => {
      try {
        return await gercek.report(id);
      } catch {
        return null; // ağ hatası: sonraki turda yeniden sorulur
      }
    };
    return { surucu, bakiye, rapor };
  }
}
