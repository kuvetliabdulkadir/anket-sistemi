// Ayarlar → E-posta (SMTP) (Faz 5 / 5.7, K8). Sözleşme: frontend/packages/api/src/settings.ts (E-posta).
// Panelde hesap yoksa .env yedeği (SMTP_*) gösterilir; o parola da panele hiç dönmez.
// Yalnız süper admin (denetleyicide). Parola hiç geri okunmaz; kaydetme önce/sonra farkıyla,
// deneme e-postası adresin maskeli hâliyle denetim kaydına yazılır.
// driver: smtp = gerçek gönderim · log = gönderme (geliştirmede LOG_RESET_LINKS ile günlüğe).
import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuditService } from '../../../audit/audit.service.js';
import { ApiError } from '../../../common/http/api-error.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { testPostasi } from '../../mail/lib/mail-text.js';
import { MailSendError } from '../../mail/mail.types.js';
import {
  maskeliAdres,
  ortamSmtp,
  sifresizYasak,
  smtpAyarlari,
  type SmtpAyarlari,
} from '../../mail/services/mail-drivers.js';
import { MailService } from '../../mail/services/mail.service.js';
import { ChannelAccountService } from '../../messaging/services/channel-account.service.js';
import { SettingsRepository } from '../repositories/settings.repository.js';

export interface EmailSettingsView extends SmtpAyarlari {
  driver: 'smtp' | 'log';
  secretSet: boolean;
  secretLast4: string | null;
  /** panel: Ayarlar'daki hesap · env: .env yedeği (SMTP_*) · none: ikisi de yok */
  source: 'panel' | 'env' | 'none';
}

export interface EmailBody extends SmtpAyarlari {
  driver: string;
  secret: string;
}

const VARSAYILAN: EmailSettingsView = {
  driver: 'log',
  host: '',
  port: 587,
  security: 'starttls',
  username: '',
  from: '',
  fromName: '',
  secretSet: false,
  secretLast4: null,
  source: 'none',
};

const EPOSTA = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SUNUCU = /^[A-Za-z0-9.-]{1,253}$/;
const gecersiz = (f: Record<string, string>) =>
  new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', f);

@Injectable()
export class EmailSettingsService {
  constructor(
    private readonly hesaplar: ChannelAccountService,
    private readonly posta: MailService,
    private readonly repo: SettingsRepository,
    private readonly audit: AuditService,
    private readonly cfg: ConfigService,
  ) {}

  async get(user: SessionUser): Promise<EmailSettingsView> {
    const h = await this.hesaplar.gorunumu(user.tenantId, 'email');
    if (!h) {
      // .env yedeği: açık alanlar gösterilir, parola ASLA (ne kendisi ne son 4 hanesi).
      // secretSet=false: panelden kaydedilecekse parola orada yeniden girilir.
      const o = ortamSmtp((k) => this.cfg.get<string>(k));
      return o
        ? {
            ...o.ayar,
            driver: 'smtp',
            secretSet: false,
            secretLast4: null,
            source: 'env',
          }
        : { ...VARSAYILAN };
    }
    const smtp = h.provider === 'smtp';
    const ayar = smtpAyarlari(h.settings);
    return {
      driver: smtp ? 'smtp' : 'log',
      ...ayar,
      // Kullanıcı adı varken parola zorunlu (kaydet); kimliksiz SMTP'de parola yoktur
      secretSet: smtp && !!ayar.username,
      secretLast4: smtp && ayar.username ? h.secretLast4 : null,
      source: 'panel',
    };
  }

  async save(
    user: SessionUser,
    b: EmailBody,
    ip: string | null,
  ): Promise<EmailSettingsView> {
    const smtp = b.driver === 'smtp';
    const f: Record<string, string> = {};
    if (b.driver !== 'smtp' && b.driver !== 'log') f.driver = 'required';
    if (smtp) {
      if (!SUNUCU.test(b.host.trim())) f.host = 'required';
      if (!Number.isInteger(b.port) || b.port < 1 || b.port > 65535)
        f.port = 'range';
      if (!['tls', 'starttls', 'none'].includes(b.security))
        f.security = 'required';
      else if (sifresizYasak({ security: b.security, host: b.host }))
        f.security = 'insecure';
      if (!EPOSTA.test(b.from.trim())) f.from = 'email';
    }
    if (b.fromName.length > 60) f.fromName = 'length';
    if (Object.keys(f).length) throw gecersiz(f);

    const eski = await this.get(user);
    const settings: SmtpAyarlari = smtp
      ? {
          host: b.host.trim(),
          port: b.port,
          security: b.security,
          username: b.username.trim(),
          from: b.from.trim(),
          fromName: b.fromName.trim(),
        }
      : { ...VARSAYILAN, fromName: b.fromName.trim() };
    await this.hesaplar.kaydet({
      tenantId: user.tenantId,
      kanal: 'email',
      provider: smtp ? 'smtp' : 'log',
      settings: { ...settings },
      secret: b.secret,
      userId: user.userId,
      // Gönderme seçiliyse ya da kimliksiz SMTP ise parola gerekmez
      gizliSerbest: !smtp || !settings.username,
      // Parola bu sunucuya bu kullanıcıyla gider: biri değişirse parola yeniden girilir
      hedefAlanlari: ['host', 'port', 'username'],
    });
    this.posta.unut(user.tenantId);
    const yeni = await this.get(user);
    await this.repo.transaction((trx) =>
      this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'setting.email',
        subjectType: 'setting',
        subjectId: 'email',
        meta: {
          diff: [
            ...(
              [
                'driver',
                'host',
                'port',
                'security',
                'username',
                'from',
                'fromName',
              ] as const
            )
              .filter((k) => String(eski[k]) !== String(yeni[k]))
              .map((k) => ({
                field: k,
                before: String(eski[k]),
                after: String(yeni[k]),
              })),
            ...(b.secret.trim()
              ? [{ field: 'secret', before: '••••', after: 'yeni' }]
              : []),
          ],
        },
        ip,
      }),
    );
    return yeni;
  }

  /** Deneme e-postası kayıtlı ayarla (üretim dışında yalnız MAIL_ALLOWLIST'e gerçek). */
  async test(user: SessionUser, to: string, ip: string | null) {
    const adres = to.trim();
    if (!EPOSTA.test(adres)) throw gecersiz({ to: 'email' });
    const kurum = (
      await this.repo.get(user.tenantId, ['general.company_name'])
    ).get('general.company_name');
    const surucu = await this.posta.surucu(user.tenantId);
    const bas = Date.now();
    let errorCode: string | null = null;
    try {
      await surucu.send({
        to: adres,
        tenantId: user.tenantId,
        ...testPostasi(typeof kurum === 'string' ? kurum : ''),
      });
    } catch (e) {
      errorCode = e instanceof MailSendError ? e.code : 'SEND_FAILED';
    }
    const h = await this.hesaplar.acik(user.tenantId, 'email');
    if (h && h.provider === 'smtp') await this.hesaplar.durum(h.id, errorCode);
    await this.repo.transaction((trx) =>
      this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'setting.emailTest',
        subjectType: 'setting',
        subjectId: 'email',
        meta: {
          to: maskeliAdres(adres),
          ok: !errorCode,
          ...(errorCode ? { errorCode } : {}),
        },
        ip,
      }),
    );
    return { ok: !errorCode, ms: Date.now() - bas, errorCode };
  }
}
