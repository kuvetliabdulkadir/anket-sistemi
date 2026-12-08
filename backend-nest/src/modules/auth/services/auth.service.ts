// Girişin iş kuralları. Kural: service yalnız işi bilir; HTTP ve SQL ayrı katmanlarda.
//
// ÖNEMLİ — transaction ve hata: başarısız giriş de iz bırakmak zorunda (sayaç + denetim kaydı).
// Hata transaction'ın İÇİNDE fırlatılırsa transaction geri alınır ve o iz silinir; bu yüzden
// başarısızlık kaydı kendi transaction'ında yazılıp commit edilir, hata ondan SONRA fırlatılır.
import { Injectable, Logger } from '@nestjs/common';
import { AuditService } from '../../../audit/audit.service.js';
import { errors } from '../../../common/http/api-error.js';
import { AuthRepository, type LoginUser } from '../repositories/auth.repository.js';
import { totpZorunluMu } from '../../../common/security/totp-enforce.js';
import { SESSION_TTL_MS } from '../lib/cookie.js';
import { hashPassword, isStrongEnough, verifyPassword } from '../lib/password.js';

/** Hatalı deneme sınırı ve kilit süresi (şemadaki yoruma göre: 10 deneme → 15 dk). */
export const HATALI_DENEME_SINIRI = 10;
export const KILIT_DAKIKA = 15;
/** Bir oturumda parola değiştirirken kabul edilen yanlış mevcut parola sayısı (O8). */
export const PAROLA_DEGISTIRME_SINIRI = 5;

export interface LoginSonucu {
  sessionId: string;
  expiresAt: Date;
  mustChangePassword: boolean;
  /** true: parola doğru ama TOTP kodu bekleniyor (oturum henüz yetkili değil). */
  needsTotp: boolean;
}

@Injectable()
export class AuthService {
  private readonly log = new Logger('Auth');

  constructor(
    private readonly repo: AuthRepository,
    private readonly audit: AuditService,
  ) {}

  /**
   * E-posta + parola ile giriş.
   * Hatanın sebebi istemciye söylenmez (kullanıcı var mı sorusu sızmasın); yalnız kilit
   * durumu ayrı kodla bildirilir, çünkü kullanıcının ne kadar bekleyeceğini bilmesi gerekir.
   */
  async login(
    email: string,
    parola: string,
    ip: string | null,
    userAgent: string | null,
  ): Promise<LoginSonucu> {
    const kullanici = await this.repo.findUserByEmail(email);

    // Kullanıcı yok: yazılacak kiracı da yok, bu yüzden yalnız sunucu kaydına düşer.
    if (!kullanici) {
      // Olmayan hesapta da bir parola doğrulaması yapılır: yanıt süresi "bu e-posta
      // kayıtlı mı" sorusunu ele vermesin.
      await verifyPassword(parola, await this.sahteOzet());
      this.log.warn(`Giriş denemesi — kullanıcı bulunamadı (${ip ?? 'ip yok'})`);
      throw errors.invalidCredentials();
    }

    if (kullanici.status !== 'active') {
      // "Hesap kapatılmış" bilgisi yalnız parolayı bilen kişiye söylenir; parola yanlışsa
      // olmayan hesapla aynı yanıt döner (dışarıdan hesap varlığı sorulamasın).
      const parolaDogru = await verifyPassword(parola, kullanici.password);
      await this.basarisizKaydet(kullanici, ip, 'disabled', false);
      throw parolaDogru ? errors.accountDisabled() : errors.invalidCredentials();
    }

    // Kilit sürüyor: parola doğru olsa bile denenmez. İstisna: bu hesabın son 90 günde başarıyla
    // girdiği IP (ofis ağı). Yoksa e-postayı bilen biri 10 yanlış parolayla hesabı sürekli
    // kilitleyip asıl kişiyi dışarıda bırakabilirdi; saldırganın IP'si kilide takılmaya devam eder.
    if (
      kullanici.locked_until &&
      kullanici.locked_until > new Date() &&
      !(await this.repo.knownLoginIp(kullanici.tenant_id, kullanici.id, ip))
    ) {
      await this.basarisizKaydet(kullanici, ip, 'locked', false);
      throw errors.accountLocked(kullanici.locked_until);
    }

    if (!(await verifyPassword(parola, kullanici.password))) {
      const kilit = await this.basarisizKaydet(kullanici, ip, 'bad_password', true);
      // Bu denemeyle kilit düştüyse kullanıcıya bekleme süresi söylenir.
      if (kilit && kilit > new Date()) throw errors.accountLocked(kilit);
      throw errors.invalidCredentials();
    }

    // Buradan sonrası başarı yolu: tek transaction, hata yoksa commit.
    // TOTP onaylıysa oturum "bekliyor" açılır: kod girilene kadar yetkili değil.
    const needsTotp = kullanici.totpConfirmed && totpZorunluMu();
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
    const sessionId = await this.repo.transaction(async (trx) => {
      // 2FA bekleniyorsa hatalı deneme sayacı burada sıfırlanmaz (kod doğrulanınca sıfırlanır).
      await this.repo.registerSuccessfulLogin(trx, kullanici.id, !needsTotp);
      const id = await this.repo.createSession(trx, kullanici.id, expiresAt, ip, userAgent, needsTotp);
      // TEK OTURUM: giriş tamamlanınca kullanıcının diğer oturumları kapanır (başka cihaz
      // ya da tarayıcıdaki panel bir sonraki istekte giriş ekranına düşer). 2FA bekleniyorsa
      // burada KAPATILMAZ, kod doğrulanınca kapatılır: yoksa yalnız parolayı bilen biri
      // asıl kullanıcıyı her denemede oturumdan atabilirdi.
      if (!needsTotp) await this.repo.revokeOtherSessions(trx, kullanici.id, id);
      // Bekleyen tek oturum (28 Kasım güvenlik): parolayı bilen biri çok sayıda "kod bekliyor"
      // oturumu toplayıp her birinde 5'er kod deneyemesin. Asıl kullanıcının açık oturumu kalır.
      else await this.repo.revokeOtherPendingSessions(trx, kullanici.id, id);
      await this.audit.append(trx, {
        tenantId: kullanici.tenant_id,
        actorId: kullanici.id,
        action: 'auth.login',
        subjectType: 'session',
        subjectId: id,
        meta: needsTotp ? { pending: 'totp' } : null,
        ip,
      });
      return id;
    });

    return {
      sessionId,
      expiresAt,
      mustChangePassword: kullanici.must_change_password,
      needsTotp,
    };
  }

  /** Olmayan hesaplar için bir kez üretilen özet (yalnız yanıt süresini eşitlemek için). */
  private sahte: Promise<string> | null = null;
  private sahteOzet(): Promise<string> {
    this.sahte ??= hashPassword('yok-boyle-bir-parola-0');
    return this.sahte;
  }

  /**
   * Başarısız denemeyi kalıcı yazar (kendi transaction'ı, commit edilir).
   * @param sayacArt Yalnız parola yanlışsa true; kilitli veya pasif hesapta sayaç artırılmaz.
   * @returns Varsa kilidin bittiği an.
   */
  private async basarisizKaydet(
    kullanici: LoginUser,
    ip: string | null,
    sebep: string,
    sayacArt: boolean,
  ): Promise<Date | null> {
    return this.repo.transaction(async (trx) => {
      const kilit = sayacArt
        ? await this.repo.registerFailedLogin(trx, kullanici.id, HATALI_DENEME_SINIRI, KILIT_DAKIKA)
        : null;

      await this.audit.append(trx, {
        tenantId: kullanici.tenant_id,
        actorId: kullanici.id,
        action: 'auth.login_failed',
        meta: { reason: sebep, locked: kilit != null },
        ip,
      });

      return kilit;
    });
  }

  /** Çıkış: oturum kapatılır ve denetime yazılır. */
  async logout(sessionId: string, userId: string, tenantId: string, ip: string | null): Promise<void> {
    await this.repo.transaction(async (trx) => {
      await this.repo.revokeSession(trx, sessionId);
      await this.audit.append(trx, {
        tenantId,
        actorId: userId,
        action: 'auth.logout',
        subjectType: 'session',
        subjectId: sessionId,
        ip,
      });
    });
  }

  /**
   * Parola değiştirme. Mevcut parola doğrulanır, yeni parola kurallara bakılır ve
   * kullanıcının **diğer** oturumları kapatılır (parola sızdıysa diğer cihazlar düşer).
   */
  async changePassword(
    userId: string,
    tenantId: string,
    sessionId: string,
    mevcut: string,
    yeni: string,
    ip: string | null,
  ): Promise<void> {
    // Doğrulamalar transaction dışında: hata durumunda geri alınacak bir şey olmasın.
    const ozet = await this.repo.getPasswordHash(userId);
    if (!(await verifyPassword(mevcut, ozet))) {
      await this.yanlisMevcutParola(userId, tenantId, sessionId, ip);
      throw errors.invalidCredentials();
    }
    if (!isStrongEnough(yeni)) throw errors.weakPassword();

    const yeniOzet = await hashPassword(yeni);

    await this.repo.transaction(async (trx) => {
      await this.repo.updatePassword(trx, userId, yeniOzet);
      await this.repo.revokeOtherSessions(trx, userId, sessionId);
      await this.audit.append(trx, {
        tenantId,
        actorId: userId,
        action: 'auth.password_changed',
        subjectType: 'user',
        subjectId: userId,
        ip,
      });
    });
  }

  /**
   * Yanlış mevcut parola (güvenlik O8): açık kalmış oturumla parola sınırsız denenemesin.
   * Hesabın hatalı deneme sayacına işlenir (girişle aynı kilit); aynı oturumda 5. yanlışta
   * oturum kapanır. Kayıt kendi transaction'ında commit edilir, hata sonra fırlatılır.
   */
  private async yanlisMevcutParola(
    userId: string,
    tenantId: string,
    sessionId: string,
    ip: string | null,
  ): Promise<void> {
    const onceki = await this.repo.countFailedPasswordChanges(tenantId, sessionId);
    const kapat = onceki + 1 >= PAROLA_DEGISTIRME_SINIRI;
    await this.repo.transaction(async (trx) => {
      await this.repo.registerFailedLogin(trx, userId, HATALI_DENEME_SINIRI, KILIT_DAKIKA);
      await this.audit.append(trx, {
        tenantId,
        actorId: userId,
        action: 'auth.password_change_failed',
        subjectType: 'session',
        subjectId: sessionId,
        meta: kapat ? { sessionRevoked: true } : null,
        ip,
      });
      if (kapat) await this.repo.revokeSession(trx, sessionId);
    });
  }
}
