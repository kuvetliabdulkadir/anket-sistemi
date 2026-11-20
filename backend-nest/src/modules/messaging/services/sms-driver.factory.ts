// Üretim dışı izin listesi sarmalayıcısı. Sürücünün kendisi artık kurumun Ayarlar → SMS hesabından
// kurulur (sms-driver.builder.ts, Faz 5 / 5.2–5.3); .env yalnız yedek.
//
// GÜVENLİK: üretim dışında gerçek SMS yalnız SMS_ALLOWLIST'teki numaralara gider; diğerleri sahte
// sürücüye düşer. Böylece zamanlayıcı geliştirme veritabanındaki kişilere yanlışlıkla SMS atamaz.
// Liste boşsa üretim dışında HİÇ gerçek SMS gitmez.
import { Logger } from '@nestjs/common';
import type { SmsDriver, SmsGonderim, SmsSonuc } from '../messaging.types.js';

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
