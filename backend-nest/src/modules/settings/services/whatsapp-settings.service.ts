// Ayarlar → WhatsApp (Faz 5 / 5.9c aç/kapa, 5.10b Meta hesabı). Yalnız süper admin (denetleyicide).
// Sözleşme: frontend/packages/api/src/settings.ts. Eski gövde {enabled} hâlâ geçerli; hesap alanları
// (phoneNumberId, apiVersion, wabaId, token) isteğe bağlı. Anahtar hiç geri okunmaz (yalnız son 4 hane).
// Hesap dist.channel_accounts'ta (kanal whatsapp, sağlayıcı meta, anahtar şifreli; 045).
import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../../../audit/audit.service.js';
import { ApiError } from '../../../common/http/api-error.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { META_SURUM } from '../../messaging/services/meta-whatsapp.driver.js';
import { ChannelAccountService } from '../../messaging/services/channel-account.service.js';
import {
  WhatsappDriverBuilder,
  waAyarlari,
} from '../../messaging/services/whatsapp-driver.builder.js';
import {
  WebhookAccountService,
  type WebhookGorunumu,
} from '../../messaging/services/webhook-account.service.js';
import { WhatsappRouter } from '../../messaging/services/whatsapp-router.service.js';
import {
  WA_AYAR_ANAHTARI,
  WhatsappSwitchService,
} from '../../messaging/services/whatsapp-switch.service.js';
import { SettingsRepository } from '../repositories/settings.repository.js';

export interface WhatsappView {
  enabled: boolean;
  /** Meta hesabı kayıtlı mı (yoksa mesajlar sahte sürücüye gider). */
  connected: boolean;
  phoneNumberId: string;
  apiVersion: string;
  /** WhatsApp Business hesap kimliği: şablon onayı Meta'dan bununla sorulur (5.10c). */
  wabaId: string;
  tokenSet: boolean;
  tokenLast4: string | null;
  lastSuccessAt: string | null;
  lastErrorCode: string | null;
  /** Webhook (058): adres, doğrulama kodu, uygulama anahtarı durumu. Meta hesabı yoksa null. */
  webhook: WebhookGorunumu | null;
}

export interface WhatsappBody {
  enabled: boolean;
  phoneNumberId?: string;
  apiVersion?: string;
  wabaId?: string;
  /** Boşsa mevcut anahtar korunur; ilk kayıtta zorunlu. */
  token?: string;
  /** Meta uygulama anahtarı (webhook imzası). Boşsa mevcut korunur. */
  appSecret?: string;
}

const NUMARA_KIMLIGI = /^\d{5,20}$/;
const SURUM = /^v\d{1,2}\.\d$/;
const UYGULAMA_ANAHTARI = /^[A-Za-z0-9]{16,128}$/;
const gecersiz = (f: Record<string, string>) =>
  new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', f);

@Injectable()
export class WhatsappSettingsService {
  constructor(
    private readonly anahtar: WhatsappSwitchService,
    private readonly hesaplar: ChannelAccountService,
    private readonly builder: WhatsappDriverBuilder,
    private readonly router: WhatsappRouter,
    private readonly webhook: WebhookAccountService,
    private readonly repo: SettingsRepository,
    private readonly audit: AuditService,
  ) {}

  async get(user: SessionUser): Promise<WhatsappView> {
    const [enabled, h] = await Promise.all([
      this.anahtar.acikMi(user.tenantId),
      this.hesaplar.gorunumu(user.tenantId, 'whatsapp'),
    ]);
    const meta = h?.provider === 'meta';
    const a = waAyarlari(h?.settings ?? {});
    return {
      enabled,
      connected: meta,
      phoneNumberId: meta ? a.phoneNumberId : '',
      apiVersion: meta ? a.apiVersion : META_SURUM,
      wabaId: meta ? a.wabaId : '',
      tokenSet: meta,
      tokenLast4: meta ? (h?.secretLast4 ?? null) : null,
      lastSuccessAt: h?.lastSuccessAt ?? null,
      lastErrorCode: h?.lastErrorCode ?? null,
      webhook: meta ? await this.webhook.gorunumu(user.tenantId) : null,
    };
  }

  /** Aç/kapa + (verildiyse) Meta hesabı. Değişmeyen alan denetime düşmez. */
  async save(
    user: SessionUser,
    b: WhatsappBody,
    ip: string | null,
  ): Promise<WhatsappView> {
    const hesapVar = b.phoneNumberId !== undefined;
    if (hesapVar) {
      const f: Record<string, string> = {};
      if (!NUMARA_KIMLIGI.test(b.phoneNumberId!.trim()))
        f.phoneNumberId = 'format';
      if (b.apiVersion && !SURUM.test(b.apiVersion.trim()))
        f.apiVersion = 'format';
      if (b.wabaId && !NUMARA_KIMLIGI.test(b.wabaId.trim()))
        f.wabaId = 'format';
      if (Object.keys(f).length) throw gecersiz(f);
    }
    const yeniAnahtar = b.appSecret?.trim() ?? '';
    if (yeniAnahtar && !UYGULAMA_ANAHTARI.test(yeniAnahtar))
      throw gecersiz({ appSecret: 'format' });

    const eski = await this.get(user);
    if (hesapVar) {
      await this.hesaplar.kaydet({
        tenantId: user.tenantId,
        kanal: 'whatsapp',
        provider: 'meta',
        settings: {
          phoneNumberId: b.phoneNumberId!.trim(),
          apiVersion: b.apiVersion?.trim() || META_SURUM,
          wabaId: b.wabaId?.trim() ?? '',
        },
        secret: b.token ?? '',
        userId: user.userId,
      });
      // Kuyruk sonraki gönderimde yeni hesapla kurulur
      this.router.unut(user.tenantId);
    }
    // Uygulama anahtarı Meta hesabına bağlı: hesap yoksa yazılamaz
    if (yeniAnahtar && !(await this.webhook.anahtarKaydet(user.tenantId, yeniAnahtar, user.userId)))
      throw gecersiz({ appSecret: 'noAccount' });
    if (eski.enabled !== b.enabled) {
      await this.repo.transaction((trx) =>
        this.repo.set(trx, user.tenantId, { [WA_AYAR_ANAHTARI]: b.enabled }),
      );
    }
    const yeni = await this.get(user);

    const diff: { field: string; before: unknown; after: unknown }[] = [];
    for (const k of [
      'enabled',
      'phoneNumberId',
      'apiVersion',
      'wabaId',
    ] as const) {
      if (eski[k] !== yeni[k])
        diff.push({ field: k, before: eski[k], after: yeni[k] });
    }
    if (b.token?.trim())
      diff.push({
        field: 'token',
        before: eski.tokenSet ? '••••' : null,
        after: 'yeni',
      });
    if (yeniAnahtar)
      diff.push({
        field: 'appSecret',
        before: eski.webhook?.appSecretSet ? '••••' : null,
        after: 'yeni',
      });
    if (diff.length) {
      await this.repo.transaction((trx) =>
        this.audit.append(trx, {
          tenantId: user.tenantId,
          actorId: user.userId,
          action: 'setting.whatsapp',
          subjectType: 'setting',
          subjectId: 'whatsapp',
          meta: { diff },
          ip,
        }),
      );
    }
    return yeni;
  }

  /** Bağlantı denemesi: mesaj göndermez, Meta'dan numara bilgisini ister. */
  async test(user: SessionUser, ip: string | null) {
    const a = await this.hesaplar.acik(user.tenantId, 'whatsapp');
    const meta = this.builder.meta(
      a
        ? {
            provider: a.provider,
            settings: waAyarlari(a.settings),
            secret: a.secret,
          }
        : null,
    );
    const sonuc = meta
      ? await meta.info()
      : ({ ok: false, code: 'NOT_CONFIGURED' } as const);
    const errorCode = sonuc.ok ? null : sonuc.code;
    if (a && meta) await this.hesaplar.durum(a.id, errorCode);
    await this.repo.transaction((trx) =>
      this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'setting.whatsappTest',
        subjectType: 'setting',
        subjectId: 'whatsapp',
        meta: { ok: sonuc.ok, ...(errorCode ? { errorCode } : {}) },
        ip,
      }),
    );
    return sonuc.ok
      ? {
          ok: true,
          phone: sonuc.phone,
          name: sonuc.name,
          quality: sonuc.quality,
          errorCode: null,
        }
      : { ok: false, errorCode };
  }
}
