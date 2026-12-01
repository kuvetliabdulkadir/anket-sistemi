// Kanal hesapları (Faz 5 / 5.1, K2): SMS / WhatsApp / e-posta sağlayıcı bilgileri.
// Gizli değer (parola, API anahtarı, erişim belirteci) yalnız şifreli saklanır ve dışarıya
// hiç verilmez: ekran yalnız "ayarlı mı" + son 4 hane görür. Açık değeri yalnız sürücü alır.
// Anahtar: ana anahtardan türetilen "channel-secret" alt anahtarı (common/security/keys.ts).
import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiError } from '../../../common/http/api-error.js';
import { decrypt, encrypt, loadKey } from '../../../common/security/crypto.js';
import { deriveKey } from '../../../common/security/keys.js';
import {
  ChannelAccountRepository,
  type HesapSatiri,
  type Kanal,
} from '../repositories/channel-account.repository.js';

/** Ekrana giden görünüm: gizli değer yok. */
export interface HesapGorunumu {
  provider: string;
  settings: Record<string, unknown>;
  secretSet: true;
  secretLast4: string | null;
  lastSuccessAt: string | null;
  lastErrorCode: string | null;
  balance: number | null;
  balanceAt: string | null;
  webhookSet: boolean;
  lastWebhookAt: string | null;
}

/** Sürücüye giden: açık gizli değerle. */
export interface AcikHesap {
  id: string;
  provider: string;
  settings: Record<string, unknown>;
  secret: string;
}

const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);

@Injectable()
export class ChannelAccountService {
  private anahtar?: Buffer;

  constructor(
    private readonly cfg: ConfigService,
    private readonly repo: ChannelAccountRepository,
  ) {}

  private key(): Buffer {
    this.anahtar ??= deriveKey(
      loadKey(this.cfg.get<string>('APP_ENCRYPTION_KEY')),
      'channel-secret',
    );
    return this.anahtar;
  }

  private static gorunum(s: HesapSatiri): HesapGorunumu {
    return {
      provider: s.provider,
      settings: s.settings,
      secretSet: true,
      secretLast4: s.secret_last4,
      lastSuccessAt: iso(s.last_success_at),
      lastErrorCode: s.last_error_code,
      balance: s.balance,
      balanceAt: iso(s.balance_at),
      webhookSet: s.webhook_secret_last4 !== null,
      lastWebhookAt: iso(s.last_webhook_at),
    };
  }

  async gorunumu(
    tenantId: string,
    kanal: Kanal,
  ): Promise<HesapGorunumu | null> {
    const s = await this.repo.bul(tenantId, kanal);
    return s ? ChannelAccountService.gorunum(s) : null;
  }

  /** Yalnız sürücü kurulumu için: açık gizli değer. Hesap yoksa null. */
  async acik(tenantId: string, kanal: Kanal): Promise<AcikHesap | null> {
    const s = await this.repo.bul(tenantId, kanal);
    if (!s) return null;
    return {
      id: s.id,
      provider: s.provider,
      settings: s.settings,
      secret: decrypt(s.credentials_enc, this.key()),
    };
  }

  /**
   * Kaydeder. `secret` boşsa mevcut değer korunur; ilk kayıtta, sağlayıcı değişince ya da
   * anahtarın gittiği yer (`hedefAlanlari`: SMS adresi, SMTP sunucusu…) değişince zorunludur.
   * Yoksa ayar yetkisi olan biri adresi kendi sunucusuna çevirip kayıtlı anahtarı ele geçirirdi.
   */
  async kaydet(v: {
    tenantId: string;
    kanal: Kanal;
    provider: string;
    settings: Record<string, unknown>;
    secret: string;
    userId: string;
    /** Gizli değeri olmayan sürücü (sahte): boş değer şifreli boş metin olarak yazılır. */
    gizliSerbest?: boolean;
    /** Değişirse kayıtlı anahtarın yeniden girilmesi gereken ayar alanları. */
    hedefAlanlari?: readonly string[];
  }): Promise<HesapGorunumu> {
    const gizli = v.secret.trim();
    const mevcut = await this.repo.bul(v.tenantId, v.kanal);
    const eskiAyar = (mevcut?.settings ?? {}) as Record<string, unknown>;
    const hedefDegisti = (v.hedefAlanlari ?? []).some(
      (k) => String(eskiAyar[k] ?? '') !== String(v.settings[k] ?? ''),
    );
    if (
      v.gizliSerbest &&
      !gizli &&
      (!mevcut || mevcut.provider !== v.provider)
    ) {
      await this.repo.yaz({
        tenantId: v.tenantId,
        kanal: v.kanal,
        provider: v.provider,
        settings: v.settings,
        sifreli: { enc: encrypt('', this.key()), last4: null },
        userId: v.userId,
      });
      return (await this.gorunumu(v.tenantId, v.kanal))!;
    }
    if (
      !gizli &&
      (!mevcut || mevcut.provider !== v.provider || hedefDegisti)
    ) {
      throw new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', {
        secret: 'required',
      });
    }
    await this.repo.yaz({
      tenantId: v.tenantId,
      kanal: v.kanal,
      provider: v.provider,
      settings: v.settings,
      sifreli: gizli
        ? {
            enc: encrypt(gizli, this.key()),
            // kısa değerin son 4 hanesi değerin çoğunu ele verir: yalnız 8+ karakterde
            last4: gizli.length >= 8 ? gizli.slice(-4) : null,
          }
        : null,
      userId: v.userId,
    });
    return (await this.gorunumu(v.tenantId, v.kanal))!;
  }

  durum(id: string, hata: string | null): Promise<void> {
    return this.repo.durum(id, hata);
  }

  bakiye(id: string, adet: number): Promise<void> {
    return this.repo.bakiye(id, adet);
  }
}
