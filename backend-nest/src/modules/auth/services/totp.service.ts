// TOTP iş kuralları: kurulum, onay, kaldırma, girişte kod doğrulama.
//
// Kurallar:
// - Kurulum iki adımlı: setup secret üretir (onaylanmamış), confirm kodu doğrulayıp onaylar.
//   Böylece QR'ı okuyamayan kullanıcı yarı yolda kalmaz, baştan başlayabilir.
// - Onayda 8 kurtarma kodu üretilir ve BİR KEZ gösterilir; veritabanında yalnız özetleri durur.
// - Kabul edilen kodun zaman adımı saklanır: aynı kod ikinci kez geçmez.
// - Hassas izni olan kullanıcı TOTP'sini kaldıramaz (o izni kullanamaz hâle gelirdi).
// - Kurtarma kodları yenilenebilir (son 5 dk'da kod doğrulanmış oturumla); eskiler geçersizleşir.
// - Telefonunu kaybeden yöneticinin 2FA'sını süper yönetici sıfırlar; kişinin oturumları kapanır,
//   bir sonraki girişte 2FA'yı yeniden kurar.
import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuditService } from '../../../audit/audit.service.js';
import { ApiError, errors } from '../../../common/http/api-error.js';
import { decrypt, encrypt, loadKey } from '../../../common/security/crypto.js';
import { deriveKey } from '../../../common/security/keys.js';
import { SENSITIVE_CODES } from '../../../common/security/permissions.js';
import { superTotpZorunluMu } from '../../../common/security/totp-enforce.js';
import { AuthRepository, type SessionUser } from '../repositories/auth.repository.js';
import { HATALI_DENEME_SINIRI, KILIT_DAKIKA } from './auth.service.js';
import { PermissionsService } from './permissions.service.js';
import { STEPUP_PENCERE_MS } from '../guards/stepup.guard.js';
import {
  createRecoveryCodes,
  createTotpSetup,
  hashRecoveryCode,
  recoveryCodeMatches,
  verifyTotp,
} from '../lib/totp.js';
import { TotpRepository } from '../repositories/totp.repository.js';

/** Aynı oturumda bu kadar yanlış koddan sonra oturum kapatılır. */
export const YANLIS_KOD_SINIRI = 5;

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
    private readonly authRepo: AuthRepository,
    private readonly perms: PermissionsService,
    private readonly audit: AuditService,
    private readonly cfg: ConfigService,
  ) {}

  /** Şifreleme anahtarı. Her çağrıda okunuyor: eksikse hata açık olsun. */
  private key(): Buffer {
    return loadKey(this.cfg.get<string>('APP_ENCRYPTION_KEY'));
  }

  /** Kurtarma kodu özetinin anahtarı (O9): ana anahtardan ayrı etiketle türetilir. */
  private kurtarmaAnahtari(): Buffer {
    return deriveKey(this.key(), 'recovery-code');
  }

  /** 1. adım: yeni secret üretir, onaylanmamış olarak kaydeder. */
  async setup(userId: string, tenantId: string, email: string, ip: string | null): Promise<SetupSonucu> {
    // Onaylı kurulum varken yeniden kurulum başlatılamaz: yoksa oturumu ele geçiren biri
    // kod sormadan 2FA'yı sıfırlardı. Değiştirmek isteyen önce kaldırır (DELETE /auth/totp).
    const mevcut = await this.repo.get(userId);
    if (mevcut?.confirmedAt) throw new ApiError(HttpStatus.CONFLICT, 'TOTP_ALREADY_ENABLED');

    const kurulum = createTotpSetup(email, (await this.repo.sirketAdi(tenantId)) ?? undefined);
    const sifreli = encrypt(kurulum.secret, this.key());

    await this.repo.transaction(async (trx) => {
      const yazildi = await this.repo.upsertSetup(trx, userId, sifreli);
      if (!yazildi) throw new ApiError(HttpStatus.CONFLICT, 'TOTP_ALREADY_ENABLED');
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
      await this.repo.replaceRecoveryCodes(trx, userId, kodlar.map((k) => hashRecoveryCode(k, this.kurtarmaAnahtari())));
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

  /** Son 5 dakikada kod doğrulanmamışsa 403 STEPUP_REQUIRED (ekran kod sorup yeniden dener). */
  private tazeOlmali(stepupAt: Date | null): void {
    const taze = stepupAt != null && Date.now() - stepupAt.getTime() < STEPUP_PENCERE_MS;
    if (!taze) {
      throw new ApiError(HttpStatus.FORBIDDEN, 'STEPUP_REQUIRED', {
        windowSeconds: String(STEPUP_PENCERE_MS / 1000),
      });
    }
  }

  /** Kalan kurtarma kodu; 2FA kurulu değilse null. */
  async recoveryLeft(userId: string, totpConfirmed: boolean): Promise<number | null> {
    return totpConfirmed ? this.repo.recoveryLeft(userId) : null;
  }

  /** Yeni 8 kurtarma kodu (eskiler geçersiz). BİR KEZ gösterilir. */
  async regenerateRecovery(
    userId: string,
    tenantId: string,
    stepupAt: Date | null,
    ip: string | null,
  ): Promise<ConfirmSonucu> {
    const kayit = await this.repo.get(userId);
    if (!kayit?.confirmedAt) throw new ApiError(HttpStatus.CONFLICT, 'TOTP_NOT_ENABLED');
    this.tazeOlmali(stepupAt);
    const kodlar = createRecoveryCodes();
    await this.repo.transaction(async (trx) => {
      await this.repo.replaceRecoveryCodes(trx, userId, kodlar.map((k) => hashRecoveryCode(k, this.kurtarmaAnahtari())));
      await this.audit.append(trx, {
        tenantId,
        actorId: userId,
        action: 'auth.totp_recovery_regenerated',
        subjectType: 'user',
        subjectId: userId,
        ip,
      });
    });
    return { recoveryCodes: kodlar };
  }

  /**
   * Süper yönetici başkasının 2FA'sını sıfırlar (telefon kayboldu). Kendi 2FA'sı kurulu ve son
   * 5 dk'da doğrulanmış olmalı. Hedefin 2FA'sı ve kurtarma kodları silinir, oturumları kapanır.
   */
  async adminReset(actor: SessionUser, targetId: string, ip: string | null): Promise<void> {
    if (!actor.isSuperAdmin) throw new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN');
    if (!actor.totpConfirmed && superTotpZorunluMu())
      throw new ApiError(HttpStatus.FORBIDDEN, 'TOTP_REQUIRED');
    // Kendi 2FA'sı için kendi akışı var (kaldırma hassas izin kuralına bağlı)
    if (targetId === actor.userId) throw new ApiError(HttpStatus.CONFLICT, 'TOTP_RESET_SELF');
    const hedef = await this.repo.tenantUser(actor.tenantId, targetId);
    if (!hedef) throw new ApiError(HttpStatus.NOT_FOUND, 'USER_NOT_FOUND');
    if (!(await this.repo.get(hedef.id))?.confirmedAt)
      throw new ApiError(HttpStatus.CONFLICT, 'TOTP_NOT_ENABLED');
    this.tazeOlmali(actor.stepupAt);
    await this.repo.transaction(async (trx) => {
      await this.repo.remove(trx, hedef.id);
      await this.repo.revokeAllSessions(trx, hedef.id);
      await this.audit.append(trx, {
        tenantId: actor.tenantId,
        actorId: actor.userId,
        action: 'auth.totp_reset',
        subjectType: 'user',
        subjectId: hedef.id,
        meta: { name: hedef.name },
        ip,
      });
    });
  }

  /**
   * TOTP'yi kaldırır. Hassas izni olan kullanıcıda reddedilir: kaldırsa o izinleri
   * kullanamaz hâle gelirdi, yani kendini kilitlerdi.
   */
  async remove(
    userId: string,
    tenantId: string,
    isSuperAdmin: boolean,
    stepupAt: Date | null,
    ip: string | null,
  ): Promise<void> {
    const yetki = await this.perms.forUser(userId, isSuperAdmin);
    const hassas = yetki.permissions.filter((k) => SENSITIVE_CODES.has(k));
    if (hassas.length > 0) {
      throw new ApiError(HttpStatus.CONFLICT, 'TOTP_REQUIRED_BY_PERMISSION', {
        permission: hassas[0]!,
      });
    }

    // GÜVENLİK: onaylı 2FA yalnız son 5 dakikada kod doğrulamış oturumdan kaldırılabilir.
    // Yoksa açık bırakılmış bir bilgisayarın başına oturan kişi tek istekle kapatırdı.
    // Girişin ikinci adımı da stepup_at'i tazeler; süre geçtiyse ekran kod sorar
    // (POST /auth/totp/stepup) ve isteği yeniden dener. Yarım (onaylanmamış) kurulumu
    // silmek kod istemez: ortada korunacak bir 2FA yok.
    const kayit = await this.repo.get(userId);
    const taze = stepupAt != null && Date.now() - stepupAt.getTime() < STEPUP_PENCERE_MS;
    if (kayit?.confirmedAt && !taze) {
      throw new ApiError(HttpStatus.FORBIDDEN, 'STEPUP_REQUIRED', {
        windowSeconds: String(STEPUP_PENCERE_MS / 1000),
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
    await this.kilitliyseDur(userId, tenantId, ip);
    const kayit = await this.repo.get(userId);
    if (!kayit?.confirmedAt) throw new ApiError(HttpStatus.BAD_REQUEST, 'TOTP_NOT_ENABLED');

    const secret = decrypt(kayit.secretEnc, this.key());
    const lastStep = kayit.lastStep != null ? Number(kayit.lastStep) : null;
    const sonuc = verifyTotp(secret, kod, lastStep);

    if (sonuc.valid) {
      await this.repo.transaction(async (trx) => {
        await this.repo.resetFailedCount(trx, userId);
        if (!(await this.repo.setLastStep(trx, userId, sonuc.timeStep)))
          throw new ApiError(HttpStatus.UNAUTHORIZED, 'TOTP_INVALID');
        await this.repo.completeSession(trx, sessionId);
        // Tek oturum: giriş şimdi tamamlandı, diğer oturumlar kapanır (bkz. auth.service).
        await this.repo.revokeOtherSessions(trx, userId, sessionId);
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

    await this.yanlisKod(userId, tenantId, sessionId, 'auth.totp_failed', ip);
    throw new ApiError(HttpStatus.UNAUTHORIZED, 'TOTP_INVALID');
  }

  /**
   * Hesap kilitliyken kod denenmez (28 Kasım güvenlik). Önceden kilit yalnız parola adımında
   * bakılıyordu: kilitten önce açılmış "kod bekliyor" oturumlarıyla kod denemesi sürebiliyordu.
   */
  private async kilitliyseDur(userId: string, tenantId: string, ip: string | null): Promise<void> {
    const kilit = await this.repo.lockedUntil(userId);
    // Parola adımındaki istisnanın aynısı: bilinen IP kilide takılmaz (auth.service)
    if (kilit && kilit > new Date() && !(await this.authRepo.knownLoginIp(tenantId, userId, ip)))
      throw errors.accountLocked(kilit);
  }

  /**
   * Yanlış kodu denetime yazar; aynı oturumda sınır aşıldıysa oturumu kapatır.
   * IP bazlı hız sınırı tek başına yetmez: parolayı (veya oturumu) ele geçiren biri IP
   * değiştirerek 6 haneli kodu denemeye devam edebilirdi. Oturum kapanınca baştan giriş
   * gerekir; orada da hesap kilidi devrededir.
   * Yanlış kod ayrıca HESABIN hatalı deneme sayacına işlenir (parola hatasıyla aynı
   * sayaç): parolayı bilen biri yeniden giriş yapıp denemeye devam ederse 10. yanlışta
   * hesap 15 dakika kilitlenir. Sayaç yalnız kod doğrulanınca sıfırlanır.
   * Kayıt kendi transaction'ında commit edilir, hata ondan SONRA fırlatılır (auth.service
   * ile aynı kural: hata transaction içinde fırlatılırsa iz de geri alınır).
   */
  private async yanlisKod(
    userId: string,
    tenantId: string,
    sessionId: string,
    action: 'auth.totp_failed' | 'auth.stepup_failed',
    ip: string | null,
  ): Promise<void> {
    const onceki = await this.repo.countFailedCodes(tenantId, sessionId);
    const kapat = onceki + 1 >= YANLIS_KOD_SINIRI;

    await this.repo.transaction(async (trx) => {
      // Sıra önemli: önce kullanıcı satırı, sonra denetim kilidi (giriş hatasıyla aynı
      // sıra; ters sıra iki isteği birbirine kilitlerdi).
      await this.repo.registerFailedCode(trx, userId, HATALI_DENEME_SINIRI, KILIT_DAKIKA);
      await this.audit.append(trx, {
        tenantId,
        actorId: userId,
        action,
        subjectType: 'session',
        subjectId: sessionId,
        meta: kapat ? { sessionRevoked: true } : null,
        ip,
      });
      if (kapat) await this.repo.revokeSession(trx, sessionId);
    });

    if (kapat) throw new ApiError(HttpStatus.UNAUTHORIZED, 'UNAUTHENTICATED');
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
    const eslesen = kodlar.find((k) => recoveryCodeMatches(kod, k.codeHash, this.kurtarmaAnahtari()));
    if (!eslesen) return false;

    return this.repo.transaction(async (trx) => {
      // Yarış durumu: aynı kod iki istekte birden gelirse yalnız biri harcar.
      const harcandi = await this.repo.useRecoveryCode(trx, eslesen.id);
      if (!harcandi) return false;

      await this.repo.resetFailedCount(trx, userId);
      await this.repo.completeSession(trx, sessionId);
      await this.repo.revokeOtherSessions(trx, userId, sessionId);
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
    await this.kilitliyseDur(userId, tenantId, ip);
    const kayit = await this.repo.get(userId);
    if (!kayit?.confirmedAt) throw new ApiError(HttpStatus.BAD_REQUEST, 'TOTP_NOT_ENABLED');

    const secret = decrypt(kayit.secretEnc, this.key());
    const lastStep = kayit.lastStep != null ? Number(kayit.lastStep) : null;
    const sonuc = verifyTotp(secret, kod, lastStep);
    if (!sonuc.valid) {
      await this.yanlisKod(userId, tenantId, sessionId, 'auth.stepup_failed', ip);
      throw new ApiError(HttpStatus.UNAUTHORIZED, 'TOTP_INVALID');
    }

    await this.repo.transaction(async (trx) => {
      await this.repo.resetFailedCount(trx, userId);
      if (!(await this.repo.setLastStep(trx, userId, sonuc.timeStep)))
        throw new ApiError(HttpStatus.UNAUTHORIZED, 'TOTP_INVALID');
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
