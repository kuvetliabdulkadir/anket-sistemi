// Ayarlar → SMS (Faz 5 / 5.2, K1, K2). Sözleşme: frontend/packages/api/src/settings.ts (SMS).
// Yalnız süper admin (denetleyicide). Gizli değer hiç geri okunmaz; kaydetme önce/sonra farkıyla,
// test SMS'i numaranın son 4 hanesiyle denetim kaydına yazılır.
// Hesap yoksa ekran .env'deki eski yapılandırmayı gösterir; ilk kaydetmede tabloya taşınır.
import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../../../audit/audit.service.js';
import { ApiError } from '../../../common/http/api-error.js';
import { normPhone } from '../../../common/text/phone.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { SmsSendError } from '../../messaging/messaging.types.js';
import { ChannelAccountService } from '../../messaging/services/channel-account.service.js';
import { SmsRouter } from '../../messaging/services/sms-router.service.js';
import {
  SMS_SURUCULERI,
  SmsDriverBuilder,
  smsAyarlari as ayarlar,
  type SmsAyarlari,
  type SmsHesabi,
} from '../../messaging/services/sms-driver.builder.js';
import { SettingsRepository } from '../repositories/settings.repository.js';

export interface SmsSettingsView extends SmsAyarlari {
  driver: string;
  secretSet: boolean;
  secretLast4: string | null;
}

export interface SmsBody extends SmsAyarlari {
  driver: string;
  secret: string;
}

const TEST_METNI = 'Anket sistemi test mesajı. Bu mesaja cevap vermeyin.';
const SEBEP_KODU: Record<string, string> = {
  invalid_number: 'INVALID_NUMBER',
  operator_rejected: 'OPERATOR_REJECTED',
  temporary: 'TEMPORARY',
};

const uretim = () => process.env.NODE_ENV === 'production';
const httpsMi = (s: string) => /^https:\/\/[^\s/]+\.[^\s]+$/.test(s.trim());
const gecersiz = (f: Record<string, string>) =>
  new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', f);

@Injectable()
export class SmsSettingsService {
  constructor(
    private readonly hesaplar: ChannelAccountService,
    private readonly builder: SmsDriverBuilder,
    private readonly router: SmsRouter,
    private readonly repo: SettingsRepository,
    private readonly audit: AuditService,
  ) {}

  /** Üretimde sahte sürücü listelenmez (ve seçilemez). */
  drivers() {
    return SMS_SURUCULERI.filter((d) => !(uretim() && d.id === 'log')).map(
      (d) => ({ ...d }),
    );
  }

  async get(user: SessionUser): Promise<SmsSettingsView> {
    const h = await this.hesaplar.gorunumu(user.tenantId, 'sms');
    if (h) {
      return {
        driver: h.provider,
        ...ayarlar(h.settings),
        secretSet: h.provider !== 'log',
        secretLast4: h.secretLast4,
      };
    }
    const o = this.builder.ortamHesabi();
    return {
      driver: o.provider,
      ...o.settings,
      secretSet: !!o.secret,
      secretLast4: o.secret.length >= 8 ? o.secret.slice(-4) : null,
    };
  }

  async save(
    user: SessionUser,
    b: SmsBody,
    ip: string | null,
  ): Promise<SmsSettingsView> {
    const sahte = b.driver === 'log';
    const f: Record<string, string> = {};
    if (!this.drivers().some((d) => d.id === b.driver)) f.driver = 'required';
    if (!sahte && !httpsMi(b.apiUrl)) f.apiUrl = 'https';
    if (!sahte && !b.username.trim()) f.username = 'required';
    if (!/^[A-Za-z0-9 .-]{3,11}$/.test(b.sender)) f.sender = 'format';
    if (!Number.isInteger(b.lowBalanceAt) || b.lowBalanceAt < 0)
      f.lowBalanceAt = 'range';
    if (Object.keys(f).length) throw gecersiz(f);

    const eski = await this.get(user);
    let secret = b.secret.trim();
    // İlk kaydetmede .env'deki anahtar tabloya taşınır (aynı sağlayıcı seçiliyse yeniden girilmez)
    if (!secret && !(await this.hesaplar.gorunumu(user.tenantId, 'sms'))) {
      const o = this.builder.ortamHesabi();
      if (o.provider === b.driver) secret = o.secret;
    }
    const settings: SmsAyarlari = {
      apiUrl: sahte ? '' : b.apiUrl.trim(),
      username: sahte ? '' : b.username.trim(),
      sender: b.sender,
      lowBalanceAt: b.lowBalanceAt,
    };
    await this.hesaplar.kaydet({
      tenantId: user.tenantId,
      kanal: 'sms',
      provider: b.driver,
      settings: { ...settings },
      secret,
      userId: user.userId,
      gizliSerbest: sahte,
    });
    // Kuyruk, OTP ve test SMS'leri sonraki gönderimde yeni hesapla kurulur (5.3)
    this.router.unut(user.tenantId);
    const yeni = await this.get(user);
    await this.repo.transaction((trx) =>
      this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'setting.sms',
        subjectType: 'setting',
        subjectId: 'sms',
        meta: {
          diff: [
            ...fark(eski, yeni),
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

  /** Kayıtlı hesap (açık gizli değerle) ya da .env yedeği. */
  private async hesap(
    tenantId: string,
  ): Promise<{ id: string | null; h: SmsHesabi }> {
    const a = await this.hesaplar.acik(tenantId, 'sms');
    if (a) {
      return {
        id: a.id,
        h: {
          provider: a.provider,
          settings: ayarlar(a.settings),
          secret: a.secret,
        },
      };
    }
    return { id: null, h: this.builder.ortamHesabi() };
  }

  /** Bağlantı durumu: bakiye sorgusu bağlantı denemesidir (kredi harcamaz). */
  async status(user: SessionUser) {
    const { id, h } = await this.hesap(user.tenantId);
    const { bakiye } = this.builder.kur(h);
    const kayit = await this.hesaplar.gorunumu(user.tenantId, 'sms');
    if (!bakiye) {
      return {
        connected: true,
        lastSuccessAt: kayit?.lastSuccessAt ?? null,
        balance: null,
        errorCode: null,
      };
    }
    const s = await bakiye();
    if (id) {
      await this.hesaplar.durum(id, s.ok ? null : s.errorCode);
      if (s.ok && s.sms !== null) await this.hesaplar.bakiye(id, s.sms);
    }
    const son = await this.hesaplar.gorunumu(user.tenantId, 'sms');
    return {
      connected: s.ok,
      lastSuccessAt: son?.lastSuccessAt ?? null,
      balance: s.ok ? s.sms : null,
      errorCode: s.ok ? null : s.errorCode,
    };
  }

  /** Test SMS'i kayıtlı ayarla gider (üretim dışında yalnız izin listesindeki numaraya gerçek). */
  async test(user: SessionUser, phone: string, ip: string | null) {
    const tel = normPhone(phone);
    if (!tel) throw gecersiz({ phone: 'invalid' });
    const { id, h } = await this.hesap(user.tenantId);
    const { surucu } = this.builder.kur(h);
    const bas = Date.now();
    let errorCode: string | null = null;
    try {
      await surucu.send({
        to: tel,
        text: TEST_METNI,
        ref: `test-${user.userId}-${bas}`,
      });
    } catch (e) {
      errorCode =
        e instanceof SmsSendError
          ? (e.code ?? SEBEP_KODU[e.reason] ?? 'TEMPORARY')
          : 'TEMPORARY';
    }
    const ms = Date.now() - bas;
    if (id) await this.hesaplar.durum(id, errorCode);
    await this.repo.transaction((trx) =>
      this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'setting.smsTest',
        subjectType: 'setting',
        subjectId: 'sms',
        meta: {
          phone: `•••• ${tel.slice(-4)}`,
          ok: !errorCode,
          ...(errorCode ? { errorCode } : {}),
        },
        ip,
      }),
    );
    return { ok: !errorCode, ms, errorCode };
  }
}

/** Önce/sonra farkı (gizli değer hariç). */
function fark(a: SmsSettingsView, b: SmsSettingsView) {
  return (['driver', 'apiUrl', 'username', 'sender', 'lowBalanceAt'] as const)
    .filter((k) => String(a[k]) !== String(b[k]))
    .map((k) => ({
      field: k,
      before: String(a[k] ?? ''),
      after: String(b[k] ?? ''),
    }));
}
