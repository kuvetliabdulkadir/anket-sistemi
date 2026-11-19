// Hangi SMS sürücüsü kullanılacak: ortamdaki SMS_PROVIDER'a göre.
//   boş / fake     → sahte sürücü (hiçbir şey gönderilmez)
//   iletimerkezi   → İleti Merkezi (ILETIMERKEZI_KEY, _HASH, _SENDER zorunlu)
//
// GÜVENLİK: üretim dışında gerçek SMS yalnız SMS_ALLOWLIST'teki numaralara gider; diğerleri sahte
// sürücüye düşer. Böylece zamanlayıcı geliştirme veritabanındaki kişilere yanlışlıkla SMS atamaz.
// Liste boşsa üretim dışında HİÇ gerçek SMS gitmez.
import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { SmsDriver, SmsGonderim, SmsSonuc } from '../messaging.types.js';
import { FakeSmsDriver } from './fake-sms.driver.js';
import { IletiMerkeziDriver } from './iletimerkezi.driver.js';

/**
 * Gerçek sürücüyü izin listesiyle sarar (yalnız üretim dışında kullanılır).
 * LOG_SMS=true ise gerçek sağlayıcıya giden metin (link dahil) de günlüğe düşer: bakiye yokken ya
 * da SMS gecikirken geliştirici linke yine ulaşabilsin. Sahte sürücü kendi satırını zaten yazar.
 */
export class IzinListesiDriver implements SmsDriver {
  readonly name: string;
  private readonly log = new Logger('SMS');
  constructor(
    private readonly gercek: SmsDriver,
    private readonly sahte: SmsDriver,
    private readonly liste: ReadonlySet<string>,
  ) {
    this.name = `${gercek.name}+izin-listesi`;
  }

  send(m: SmsGonderim): Promise<SmsSonuc> {
    if (!this.liste.has(m.to)) return this.sahte.send(m);
    if (process.env.LOG_SMS === 'true') {
      // Numaranın yalnız son 4 hanesi yazılır.
      this.log.log(`→ ${this.gercek.name} …${m.to.slice(-4)}: ${m.text}`);
    }
    return this.gercek.send(m);
  }
}

/** "+905551112233, 05321234567" → normalize numaralar kümesi (+90…). */
export function izinListesi(ham: string | undefined): Set<string> {
  const out = new Set<string>();
  for (const parca of (ham ?? '').split(',')) {
    const rakam = parca.replace(/\D/g, '');
    if (!rakam) continue;
    const yerel = rakam.replace(/^90/, '').replace(/^0/, '');
    if (/^5\d{9}$/.test(yerel)) out.add(`+90${yerel}`);
  }
  return out;
}

export function smsDriverFactory(cfg: ConfigService): SmsDriver {
  const log = new Logger('SmsSurucu');
  const saglayici = (cfg.get<string>('SMS_PROVIDER') ?? '')
    .trim()
    .toLowerCase();
  const sahte = new FakeSmsDriver();
  if (!saglayici || saglayici === 'fake') return sahte;

  if (saglayici !== 'iletimerkezi')
    throw new Error(`Bilinmeyen SMS_PROVIDER: ${saglayici}`);
  const key = cfg.get<string>('ILETIMERKEZI_KEY');
  const hash = cfg.get<string>('ILETIMERKEZI_HASH');
  const sender = cfg.get<string>('ILETIMERKEZI_SENDER');
  if (!key || !hash || !sender) {
    throw new Error(
      'SMS_PROVIDER=iletimerkezi için ILETIMERKEZI_KEY, ILETIMERKEZI_HASH ve ILETIMERKEZI_SENDER gerekli',
    );
  }
  const iys = cfg.get<string>('ILETIMERKEZI_IYS') === '1' ? '1' : '0';
  const iysList =
    cfg.get<string>('ILETIMERKEZI_IYS_LIST') === 'TACIR' ? 'TACIR' : 'BIREYSEL';
  const gercek = new IletiMerkeziDriver({ key, hash, sender, iys, iysList });

  if (process.env.NODE_ENV === 'production') return gercek;
  const liste = izinListesi(cfg.get<string>('SMS_ALLOWLIST'));
  log.log(
    `İleti Merkezi açık; üretim dışı: yalnız ${liste.size} izinli numaraya gerçek SMS`,
  );
  return new IzinListesiDriver(gercek, sahte, liste);
}
