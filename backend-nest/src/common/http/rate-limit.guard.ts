// IP bazlı hız sınırı. Hesap başına kilit (iam.users.locked_until) tek hesaba yapılan
// saldırıyı durdurur ama saldırgan her denemede başka e-posta yazarsa hiçbir fren olmaz;
// bu guard o açığı kapatır.
//
// Sayaç süreç belleğinde tutulur. Tek API süreci için yeterli; birden fazla süreç
// çalıştırıldığında sınır süreç başına uygulanır (o noktada Nginx limit_req veya
// paylaşımlı sayaç gerekir — Faz 7 dağıtım işi).
import {
  CanActivate,
  HttpStatus,
  Injectable,
  type ExecutionContext,
} from '@nestjs/common';
import type { Request } from 'express';
import { ApiError } from './api-error.js';

/** Bir IP'nin penceredeki denemeleri. */
interface Pencere {
  sayi: number;
  /** Pencerenin bittiği an (ms). */
  bitis: number;
}

/** Süresi geçmiş kayıtların ayıklanma aralığı. */
const TEMIZLIK_ARALIGI_MS = 60 * 1000;

export interface RateLimitAyar {
  /** Pencere uzunluğu (ms). */
  pencereMs: number;
  /** Pencerede kabul edilen en fazla istek. */
  enFazla: number;
  /** Guard örneği başına eşzamanlı IP sayısı. */
  kapasite?: number;
}

/**
 * Sayaçları tutan temel guard. Alt sınıf ayarları verir.
 * Bellek sızmaması için süresi geçmiş kayıtlar ayıklanır; ama her istekte değil, en çok
 * dakikada bir: çok sayıda farklı IP geldiğinde her istekte bütün listeyi taramak
 * sunucuyu yavaşlatırdı. Süresi geçmiş tek kayıt zaten okunurken yenilenir.
 */
export abstract class RateLimitGuard implements CanActivate {
  private readonly pencereler = new Map<string, Pencere>();
  private sonTemizlik = 0;
  protected abstract ayar(): RateLimitAyar;

  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<Request>();
    const anahtar = req.ip ?? 'bilinmeyen';
    const { pencereMs, enFazla, kapasite = 50_000 } = this.ayar();
    const simdi = Date.now();

    this.temizle(simdi);

    const mevcut = this.pencereler.get(anahtar);
    if (!mevcut || mevcut.bitis <= simdi) {
      // Sabit süreli pencereleri bitiş sırasıyla tut. Doluysa etkin sayaçları
      // silmeden yalnız en eski kaydı kontrol et (tam tarama gerekmez).
      if (mevcut) this.pencereler.delete(anahtar);
      if (this.pencereler.size >= kapasite) {
        const ilk = this.pencereler.entries().next().value;
        if (!ilk || ilk[1].bitis > simdi) {
          throw new ApiError(HttpStatus.TOO_MANY_REQUESTS, 'RATE_LIMITED', {
            retryAfter: String(Math.ceil(((ilk?.[1].bitis ?? simdi + pencereMs) - simdi) / 1000)),
          });
        }
        this.pencereler.delete(ilk[0]);
      }
      this.pencereler.set(anahtar, { sayi: 1, bitis: simdi + pencereMs });
      return true;
    }

    mevcut.sayi += 1;
    if (mevcut.sayi > enFazla) {
      const kalanSaniye = Math.ceil((mevcut.bitis - simdi) / 1000);
      throw new ApiError(HttpStatus.TOO_MANY_REQUESTS, 'RATE_LIMITED', {
        retryAfter: String(kalanSaniye),
      });
    }
    return true;
  }

  /** Testlerde sayaçları sıfırlamak için. */
  sifirla(): void {
    this.pencereler.clear();
    this.sonTemizlik = 0;
  }

  private temizle(simdi: number): void {
    if (simdi - this.sonTemizlik < TEMIZLIK_ARALIGI_MS) return;
    this.sonTemizlik = simdi;
    for (const [k, v] of this.pencereler) {
      if (v.bitis <= simdi) this.pencereler.delete(k);
    }
  }
}

/**
 * Giriş uçları için sınır: 10 dakikada 30 deneme.
 * Normal kullanıcı parolasını birkaç kez yanlış yazar; 30 deneme onu etkilemez ama
 * e-posta listesi deneyen bir saldırganı durdurur.
 */
@Injectable()
export class LoginRateLimitGuard extends RateLimitGuard {
  protected ayar(): RateLimitAyar {
    return { pencereMs: 10 * 60 * 1000, enFazla: 30 };
  }
}
