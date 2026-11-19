// Davet ve parola sıfırlamanın iş kuralları.
//
// Tasarımın özü: parola hiçbir zaman yöneticinin elinde veya e-postada olmaz.
// Yönetici yalnız ad + e-posta girer, kullanıcıya tek kullanımlık bağlantı gider,
// kullanıcı parolasını kendi kurar.
//
// SMTP geldiğinde değişecek tek yer: gönderme adımı. Bağlantıyı üreten ve doğrulayan
// kod aynı kalır (şimdilik bağlantı çağırana döndürülüyor, panel gösteriyor).
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuditService } from '../../../audit/audit.service.js';
import { ApiError } from '../../../common/http/api-error.js';
import { hashPassword, isStrongEnough } from '../lib/password.js';
import {
  buildPasswordLink,
  createPasswordToken,
  hashToken,
  type TokenAmaci,
} from '../lib/password-token.js';
import { PasswordTokenRepository, type TokenKaydi } from '../repositories/password-token.repository.js';

/** Bağlantı üretildiğinde dönen bilgi. */
export interface DavetSonucu {
  userId: string;
  /** Kullanıcıya iletilecek bağlantı. SMTP gelince e-postayla da gönderilecek. */
  link: string;
  expiresAt: Date;
}

/** Bağlantı ekranının ihtiyacı. */
export interface TokenBilgisi {
  name: string;
  email: string | null;
  purpose: TokenAmaci;
}

@Injectable()
export class PasswordTokenService {
  private readonly log = new Logger('Davet');

  constructor(
    private readonly repo: PasswordTokenRepository,
    private readonly audit: AuditService,
    private readonly cfg: ConfigService,
  ) {}

  private panelUrl(): string {
    return this.cfg.get<string>('PANEL_URL') ?? 'http://localhost:5173';
  }

  /** Yeni yönetici kullanıcı oluşturur (parolasız) ve davet bağlantısı üretir. */
  async inviteNewUser(
    tenantId: string,
    name: string,
    email: string,
    davetEdenId: string,
    ip: string | null,
  ): Promise<DavetSonucu> {
    if (await this.repo.emailTaken(tenantId, email)) {
      throw new ApiError(HttpStatus.CONFLICT, 'EMAIL_TAKEN', { email: 'TAKEN' });
    }

    const uretilen = createPasswordToken();

    const userId = await this.repo.transaction(async (trx) => {
      const id = await this.repo.createUser(trx, tenantId, name, email);
      await this.repo.create(trx, id, uretilen.hash, 'invite', uretilen.expiresAt, davetEdenId);
      await this.audit.append(trx, {
        tenantId,
        actorId: davetEdenId,
        action: 'user.invited',
        subjectType: 'user',
        subjectId: id,
        meta: { email },
        ip,
      });
      return id;
    });

    return {
      userId,
      link: buildPasswordLink(this.panelUrl(), 'invite', uretilen.token),
      expiresAt: uretilen.expiresAt,
    };
  }

  /** Var olan kullanıcıya yeni davet bağlantısı (eskisi süresi dolduysa). */
  async reinvite(
    userId: string,
    tenantId: string,
    davetEdenId: string,
    ip: string | null,
  ): Promise<DavetSonucu> {
    // GÜVENLİK: hedef kullanıcı çağıranın kiracısında olmalı. Bu kontrol yokken başka
    // kiracıdaki bir hesaba parola kurma bağlantısı üretilebiliyordu.
    if (!(await this.repo.invitable(tenantId, userId))) {
      throw new ApiError(HttpStatus.NOT_FOUND, 'USER_NOT_FOUND');
    }

    const uretilen = createPasswordToken();

    await this.repo.transaction(async (trx) => {
      await this.repo.create(trx, userId, uretilen.hash, 'invite', uretilen.expiresAt, davetEdenId);
      await this.audit.append(trx, {
        tenantId,
        actorId: davetEdenId,
        action: 'user.reinvited',
        subjectType: 'user',
        subjectId: userId,
        ip,
      });
    });

    return {
      userId,
      link: buildPasswordLink(this.panelUrl(), 'invite', uretilen.token),
      expiresAt: uretilen.expiresAt,
    };
  }

  /**
   * Parolamı unuttum. Kullanıcı yoksa da SESSİZCE başarılı döner: dışarıdan
   * "bu e-posta kayıtlı mı" sorusu sorulamasın.
   * @returns Bağlantı yalnız kullanıcı varsa döner (geliştirme sırasında gösterilir).
   */
  async requestReset(email: string, ip: string | null): Promise<DavetSonucu | null> {
    const kullanici = await this.repo.findUserByEmail(email);
    if (!kullanici) {
      this.log.warn(`Parola sıfırlama isteği — kullanıcı bulunamadı (${ip ?? 'ip yok'})`);
      return null;
    }

    const uretilen = createPasswordToken();

    await this.repo.transaction(async (trx) => {
      await this.repo.create(trx, kullanici.id, uretilen.hash, 'reset', uretilen.expiresAt, null);
      await this.audit.append(trx, {
        tenantId: kullanici.tenantId,
        actorId: kullanici.id,
        action: 'auth.password_reset_requested',
        subjectType: 'user',
        subjectId: kullanici.id,
        ip,
      });
    });

    return {
      userId: kullanici.id,
      link: buildPasswordLink(this.panelUrl(), 'reset', uretilen.token),
      expiresAt: uretilen.expiresAt,
    };
  }

  /** Ekran bağlantıyı açtığında: geçerli mi, kime ait. */
  async inspect(token: string): Promise<TokenBilgisi> {
    const kayit = await this.bul(token);
    return { name: kayit.name, email: kayit.email, purpose: kayit.purpose };
  }

  /**
   * Parolayı kurar: bağlantı harcanır, kullanıcının tüm oturumları kapatılır.
   * Oturumların kapatılması önemli: parola sıfırlanıyorsa hesabı ele geçiren birinin
   * açık oturumu da düşsün.
   */
  async setPassword(token: string, yeniParola: string, ip: string | null): Promise<void> {
    const kayit = await this.bul(token);
    if (!isStrongEnough(yeniParola)) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'WEAK_PASSWORD', { password: 'WEAK' });
    }

    const ozet = await hashPassword(yeniParola);

    await this.repo.transaction(async (trx) => {
      // Yarış durumu: aynı bağlantı iki kez gelirse yalnız biri geçer.
      const harcandi = await this.repo.use(trx, kayit.id);
      if (!harcandi) throw new ApiError(HttpStatus.GONE, 'TOKEN_INVALID');

      await this.repo.setPassword(trx, kayit.userId, ozet);
      await this.repo.revokeAllSessions(trx, kayit.userId);
      await this.audit.append(trx, {
        tenantId: kayit.tenantId,
        actorId: kayit.userId,
        action: kayit.purpose === 'invite' ? 'user.activated' : 'auth.password_reset',
        subjectType: 'user',
        subjectId: kayit.userId,
        ip,
      });
    });
  }

  /** Geçerli bağlantıyı bulur; yoksa tek ve aynı hata (süresi mi doldu, kullanıldı mı söylenmez). */
  private async bul(token: string): Promise<TokenKaydi> {
    const kayit = await this.repo.findValid(hashToken(token));
    if (!kayit) throw new ApiError(HttpStatus.GONE, 'TOKEN_INVALID');
    return kayit;
  }
}
