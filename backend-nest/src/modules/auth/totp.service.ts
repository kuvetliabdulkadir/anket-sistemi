// TOTP iş kuralları: kurulum, onay, kaldırma, girişte kod doğrulama.
//
// Kurallar:
// - Kurulum iki adımlı: setup secret üretir (onaylanmamış), confirm kodu doğrulayıp onaylar.
//   Böylece QR'ı okuyamayan kullanıcı yarı yolda kalmaz, baştan başlayabilir.
// - Onayda 8 kurtarma kodu üretilir ve BİR KEZ gösterilir; veritabanında yalnız özetleri durur.
// - Kabul edilen kodun zaman adımı saklanır: aynı kod ikinci kez geçmez.
// - Hassas izni olan kullanıcı TOTP'sini kaldıramaz (o izni kullanamaz hâle gelirdi).
import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuditService } from '../../audit/audit.service.js';
import { ApiError } from '../../common/api-error.js';
import { decrypt, encrypt, loadKey } from '../../common/crypto.js';
import { SENSITIVE_CODES } from '../../common/permissions.js';
import { PermissionsService } from './permissions.service.js';
import {
  createRecoveryCodes,
  createTotpSetup,
  hashRecoveryCode,
  recoveryCodeMatches,
  verifyTotp,
} from './totp.js';
import { TotpRepository } from './totp.repository.js';

export interface SetupSonucu {
  /** QR üretmek için otpauth adresi. */
  uri: string;
  /** QR okutamayan kullanıcı elle girsin diye secret. */
  secret: string;
}

export interface ConfirmSonucu {
  /** Bir kez gösterilecek kurtarma kodları. */
  recoveryCodes: string[];
}

@Injectable()
export class TotpService {
  constructor(
    private readonly repo: TotpRepository,
    private readonly perms: PermissionsService,
    private readonly audit: AuditService,
    private readonly cfg: ConfigService,
  ) {}

  /** Şifreleme anahtarı. Her çağrıda okunuyor: eksikse hata açık olsun. */
  private key(): Buffer {
    return loadKey(this.cfg.get<string>('APP_ENCRYPTION_KEY'));
  }

  /** 1. adım: yeni secret üretir, onaylanmamış olarak kaydeder. */
  async setup(userId: string, tenantId: string, email: string, ip: string | null): Promise<SetupSonucu> {
    const kurulum = createTotpSetup(email);
    const sifreli = encrypt(kurulum.secret, this.key());

    await this.repo.transaction(async (trx) => {
      await this.repo.upsertSetup(trx, userId, sifreli);
      await this.audit.append(trx, {
        tenantId,
        actorId: userId,
        action: 'auth.totp_setup_started',
        subjectType: 'user',
        subjectId: userId,
        ip,
      });
    });

    return { uri: kurulum.uri, secret: kurulum.secret };
  }

  /** 2. adım: kodu doğrular, onaylar ve kurtarma kodlarını üretir. */
  async confirm(
    userId: string,
    tenantId: string,
    kod: string,
    ip: string | null,
  ): Promise<ConfirmSonucu> {
    const kayit = await this.repo.get(userId);
    if (!kayit) throw new ApiError(HttpStatus.BAD_REQUEST, 'TOTP_NOT_STARTED');
    if (kayit.confirmedAt) throw new ApiError(HttpStatus.CONFLICT, 'TOTP_ALREADY_ENABLED');

    const secret = decrypt(kayit.secretEnc, this.key());
    const sonuc = verifyTotp(secret, kod, null);
    if (!sonuc.valid) throw new ApiError(HttpStatus.BAD_REQUEST, 'TOTP_INVALID');

    const kodlar = createRecoveryCodes();

    await this.repo.transaction(async (trx) => {
      await this.repo.confirm(trx, userId, sonuc.timeStep);
      await this.repo.replaceRecoveryCodes(trx, userId, kodlar.map(hashRecoveryCode));
      await this.audit.append(trx, {
        tenantId,
        actorId: userId,
        action: 'auth.totp_enabled',
        subjectType: 'user',
        subjectId: userId,
        ip,
      });
    });

    return { recoveryCodes: kodlar };
  }

  /**
   * TOTP'yi kaldırır. Hassas izni olan kullanıcıda reddedilir: kaldırsa o izinleri
   * kullanamaz hâle gelirdi, yani kendini kilitlerdi.
   */
  async remove(
    userId: string,
    tenantId: string,
    isSuperAdmin: boolean,
    ip: string | null,
  ): Promise<void> {
    const yetki = await this.perms.forUser(userId, isSuperAdmin);
    const hassas = yetki.permissions.filter((k) => SENSITIVE_CODES.has(k));
    if (hassas.length > 0) {
      throw new ApiError(HttpStatus.CONFLICT, 'TOTP_REQUIRED_BY_PERMISSION', {
        permission: hassas[0]!,
      });
    }

    await this.repo.transaction(async (trx) => {
      await this.repo.remove(trx, userId);
      await this.audit.append(trx, {
        tenantId,
        actorId: userId,
        action: 'auth.totp_disabled',
        subjectType: 'user',
        subjectId: userId,
        ip,
      });
    });
  }

  /**
   * Girişin ikinci adımı: kod (veya kurtarma kodu) doğruysa oturum yetkilendirilir.
   * @returns Kurtarma kodu kullanıldıysa kalan kod sayısı.
   */
  async verifyLogin(
    userId: string,
    tenantId: string,
    sessionId: string,
    kod: string,
    ip: string | null,
  ): Promise<{ usedRecoveryCode: boolean; remainingRecoveryCodes: number }> {
    const kayit = await this.repo.get(userId);
    if (!kayit?.confirmedAt) throw new ApiError(HttpStatus.BAD_REQUEST, 'TOTP_NOT_ENABLED');

    const secret = decrypt(kayit.secretEnc, this.key());
    const lastStep = kayit.lastStep != null ? Number(kayit.lastStep) : null;
    const sonuc = verifyTotp(secret, kod, lastStep);

    if (sonuc.valid) {
      await this.repo.transaction(async (trx) => {
        await this.repo.setLastStep(trx, userId, sonuc.timeStep);
        await this.repo.completeSession(trx, sessionId);
        await this.audit.append(trx, {
          tenantId,
          actorId: userId,
          action: 'auth.totp_verified',
          subjectType: 'session',
          subjectId: sessionId,
          ip,
        });
      });
      return {
        usedRecoveryCode: false,
        remainingRecoveryCodes: await this.repo.countUnusedRecoveryCodes(userId),
      };
    }

    // Kod geçmediyse kurtarma kodu olabilir.
    const kurtarma = await this.kurtarmaKoduDene(userId, tenantId, sessionId, kod, ip);
    if (kurtarma) {
      return {
        usedRecoveryCode: true,
        remainingRecoveryCodes: await this.repo.countUnusedRecoveryCodes(userId),
      };
    }

    await this.repo.transaction((trx) =>
      this.audit.append(trx, {
        tenantId,
        actorId: userId,
        action: 'auth.totp_failed',
        subjectType: 'session',
        subjectId: sessionId,
        ip,
      }),
    );
    throw new ApiError(HttpStatus.UNAUTHORIZED, 'TOTP_INVALID');
  }

  /** Kurtarma kodunu arar ve harcar. */
  private async kurtarmaKoduDene(
    userId: string,
    tenantId: string,
    sessionId: string,
    kod: string,
    ip: string | null,
  ): Promise<boolean> {
    const kodlar = await this.repo.unusedRecoveryCodes(userId);
    const eslesen = kodlar.find((k) => recoveryCodeMatches(kod, k.codeHash));
    if (!eslesen) return false;

    return this.repo.transaction(async (trx) => {
      // Yarış durumu: aynı kod iki istekte birden gelirse yalnız biri harcar.
      const harcandi = await this.repo.useRecoveryCode(trx, eslesen.id);
      if (!harcandi) return false;

      await this.repo.completeSession(trx, sessionId);
      await this.audit.append(trx, {
        tenantId,
        actorId: userId,
        action: 'auth.totp_recovery_used',
        subjectType: 'session',
        subjectId: sessionId,
        ip,
      });
      return true;
    });
  }

  /**
   * Hassas işlem öncesi yeniden doğrulama. Doğruysa oturumun stepup_at'i tazelenir ve
   * StepUpGuard 5 dakika boyunca geçirir.
   * @param gerekce Kullanıcının yazdığı gerekçe; denetim kaydına meta olarak yazılır.
   */
  async stepUp(
    userId: string,
    tenantId: string,
    sessionId: string,
    kod: string,
    ip: string | null,
    gerekce?: string,
  ): Promise<void> {
    const kayit = await this.repo.get(userId);
    if (!kayit?.confirmedAt) throw new ApiError(HttpStatus.BAD_REQUEST, 'TOTP_NOT_ENABLED');

    const secret = decrypt(kayit.secretEnc, this.key());
    const lastStep = kayit.lastStep != null ? Number(kayit.lastStep) : null;
    const sonuc = verifyTotp(secret, kod, lastStep);
    if (!sonuc.valid) throw new ApiError(HttpStatus.UNAUTHORIZED, 'TOTP_INVALID');

    await this.repo.transaction(async (trx) => {
      await this.repo.setLastStep(trx, userId, sonuc.timeStep);
      await this.repo.touchStepup(trx, sessionId);
      await this.audit.append(trx, {
        tenantId,
        actorId: userId,
        action: 'auth.stepup',
        subjectType: 'session',
        subjectId: sessionId,
        meta: gerekce ? { reason: gerekce } : null,
        ip,
      });
    });
  }
}
