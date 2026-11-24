// Doldurma uçlarında IP bazlı fren: yalnız HATALI denemeler sayılır (geçersiz link, yanlış kod).
// Aynı ofisteki çalışanlar tek IP'yi paylaşabilir; geçerli linkle doldurma hiç sayılmaz, bu yüzden
// kalabalık bir şube etkilenmez. Link tahmin eden biri ise 10 dakikada 30 hatadan sonra durur.
// Davet başına kod sınırı (5 deneme) ayrıca takeover kurallarında; bu fren davetler ARASI denemeyi keser.
//
// Sayaç süreç belleğinde (giriş sınırıyla aynı varsayım: tek API süreci).
import { HttpStatus, Injectable } from '@nestjs/common';
import { ApiError } from '../../../common/http/api-error.js';

export const FILL_FREN = {
  pencereMs: 10 * 60 * 1000,
  enFazlaHata: 30,
};

/** Hatalı deneme sayılan sunucu kodları. */
export const SAYILAN_HATALAR = new Set([
  'LINK_INVALID',
  'TAKEOVER_CODE_WRONG',
  'TAKEOVER_LOCKED',
]);

interface Pencere {
  sayi: number;
  bitis: number;
}

@Injectable()
export class FillAbuseService {
  private readonly pencereler = new Map<string, Pencere>();
  private sonTemizlik = 0;

  /** Sınır aşıldıysa 429 RATE_LIMITED (retryAfter = saniye). */
  denetle(ip: string): void {
    const simdi = Date.now();
    this.temizle(simdi);
    const p = this.pencereler.get(ip);
    if (p && p.bitis > simdi && p.sayi >= FILL_FREN.enFazlaHata) {
      throw new ApiError(HttpStatus.TOO_MANY_REQUESTS, 'RATE_LIMITED', {
        retryAfter: String(Math.ceil((p.bitis - simdi) / 1000)),
      });
    }
  }

  /** Bir hatalı deneme yaz. */
  hata(ip: string): void {
    const simdi = Date.now();
    const p = this.pencereler.get(ip);
    if (!p || p.bitis <= simdi) {
      this.pencereler.set(ip, { sayi: 1, bitis: simdi + FILL_FREN.pencereMs });
    } else {
      p.sayi += 1;
    }
  }

  /** Testlerde sayaçları sıfırlamak için. */
  sifirla(): void {
    this.pencereler.clear();
    this.sonTemizlik = 0;
  }

  /** Süresi geçmiş kayıtlar en çok dakikada bir ayıklanır. */
  private temizle(simdi: number): void {
    if (simdi - this.sonTemizlik < 60_000) return;
    this.sonTemizlik = simdi;
    for (const [k, v] of this.pencereler)
      if (v.bitis <= simdi) this.pencereler.delete(k);
  }
}
