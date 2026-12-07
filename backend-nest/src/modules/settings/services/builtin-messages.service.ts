// Yerleşik davet / hatırlatma metinleri (koddaki varsayılan) — kurum başına düzenlenir.
// Sözleşme: frontend/packages/api/src/settings.ts (builtinMessagesApi). Yetki: messageTemplates.manage.
// Saklama: sys.settings 'messages.builtin'. Kurallar mesaj şablonlarıyla aynı (templates.service.ts):
// tanımsız yer tutucu reddedilir, davette {link} zorunlu, konuda {link} yasak. Olay alanları burada
// geçersiz: elle gönderimde de kullanıldığı için yalnız temel değişkenler.
import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../../../audit/audit.service.js';
import { ApiError } from '../../../common/http/api-error.js';
import { squash } from '../../../common/text/text.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import {
  VARSAYILAN_EPOSTA,
  YERLESIK_ANAHTAR,
  YERLESIK_KANALLAR,
  YERLESIK_TURLER,
  yerlesikOku,
  type YerlesikAyar,
  type YerlesikKanal,
  type YerlesikTur,
} from '../../messaging/lib/builtin-messages.js';
import { asilAd, tanimsizBul, tutucular } from '../../messaging/lib/placeholders.js';
import { VARSAYILAN_METIN } from '../../messaging/lib/sms-text.js';
import type { BuiltinMessageDto } from '../dto/builtin-message.dto.js';
import { SettingsRepository } from '../repositories/settings.repository.js';

const SMS_EN_FAZLA = 1000;
const EPOSTA_EN_FAZLA = 4000;

export interface BuiltinMessageView {
  channel: YerlesikKanal;
  kind: YerlesikTur;
  default: { subject?: string; body: string };
  custom: { subject?: string; body: string } | null;
}

const hata = {
  notFound: () => new ApiError(HttpStatus.NOT_FOUND, 'BUILTIN_MESSAGE_NOT_FOUND'),
  validation: (f: Record<string, string>) =>
    new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', f),
};

@Injectable()
export class BuiltinMessagesService {
  constructor(
    private readonly repo: SettingsRepository,
    private readonly audit: AuditService,
  ) {}

  async list(user: SessionUser): Promise<BuiltinMessageView[]> {
    const ayar = await this.oku(user.tenantId);
    const sonuc: BuiltinMessageView[] = [];
    for (const channel of YERLESIK_KANALLAR) {
      for (const kind of YERLESIK_TURLER) {
        sonuc.push(
          channel === 'sms'
            ? {
                channel,
                kind,
                default: { body: VARSAYILAN_METIN[kind] },
                custom: ayar.sms?.[kind] ? { body: ayar.sms[kind]! } : null,
              }
            : {
                channel,
                kind,
                default: VARSAYILAN_EPOSTA[kind],
                custom: ayar.email?.[kind] ?? null,
              },
        );
      }
    }
    return sonuc;
  }

  async save(
    user: SessionUser,
    channel: string,
    kind: string,
    dto: BuiltinMessageDto,
    ip: string | null,
  ): Promise<BuiltinMessageView> {
    const [k, t] = this.kontrol(channel, kind);
    const veri = this.dogrula(k, t, dto);
    await this.yaz(user, k, t, veri, 'setting.builtinMessage', ip);
    return (await this.list(user)).find((x) => x.channel === k && x.kind === t)!;
  }

  async reset(user: SessionUser, channel: string, kind: string, ip: string | null): Promise<void> {
    const [k, t] = this.kontrol(channel, kind);
    await this.yaz(user, k, t, null, 'setting.builtinMessageReset', ip);
  }

  // --- Yardımcılar ---

  private kontrol(channel: string, kind: string): [YerlesikKanal, YerlesikTur] {
    if (!(YERLESIK_KANALLAR as readonly string[]).includes(channel)) throw hata.notFound();
    if (!(YERLESIK_TURLER as readonly string[]).includes(kind)) throw hata.notFound();
    return [channel as YerlesikKanal, kind as YerlesikTur];
  }

  private async oku(tenantId: string): Promise<YerlesikAyar> {
    const m = await this.repo.get(tenantId, [YERLESIK_ANAHTAR]);
    return yerlesikOku(m.get(YERLESIK_ANAHTAR));
  }

  /** Yeni değeri ayara işler (null: o metni sil) ve denetim kaydını aynı işlemde yazar. */
  private async yaz(
    user: SessionUser,
    k: YerlesikKanal,
    t: YerlesikTur,
    veri: { subject: string | null; body: string } | null,
    action: 'setting.builtinMessage' | 'setting.builtinMessageReset',
    ip: string | null,
  ): Promise<void> {
    await this.repo.transaction(async (trx) => {
      const ayar = await this.oku(user.tenantId);
      if (k === 'sms') {
        const sms = { ...ayar.sms };
        if (veri) sms[t] = veri.body;
        else delete sms[t];
        ayar.sms = sms;
      } else {
        const email = { ...ayar.email };
        if (veri) email[t] = { subject: veri.subject!, body: veri.body };
        else delete email[t];
        ayar.email = email;
      }
      await this.repo.set(trx, user.tenantId, { [YERLESIK_ANAHTAR]: ayar });
      await this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action,
        subjectType: 'setting',
        subjectId: 'builtinMessage',
        // Metin günlüğe yazılmaz (uzun ve gereksiz)
        meta: { channel: k, kind: t },
        ip,
      });
    });
  }

  /** Şablon kurallarıyla aynı; olay alanı kodu kabul edilmez (alan listesi boş). */
  private dogrula(
    k: YerlesikKanal,
    t: YerlesikTur,
    dto: BuiltinMessageDto,
  ): { subject: string | null; body: string } {
    const eposta = k === 'email';
    const body = (dto.body ?? '').trim();
    if (!body) throw hata.validation({ body: 'required' });
    if (body.length > (eposta ? EPOSTA_EN_FAZLA : SMS_EN_FAZLA)) throw hata.validation({ body: 'tooLong' });
    const tanimsiz = tanimsizBul(body);
    if (tanimsiz) throw hata.validation({ body: `unknownPlaceholder:${tanimsiz}` });

    let subject: string | null = null;
    if (eposta) {
      subject = squash(dto.subject ?? '');
      if (!subject) throw hata.validation({ subject: 'required' });
      const konuTanimsiz = tutucular(subject).find(
        (x) => tanimsizBul(`{${x}}`) !== undefined || asilAd(x) === 'link',
      );
      if (konuTanimsiz) throw hata.validation({ subject: `unknownPlaceholder:${konuTanimsiz}` });
    }
    // Davet metninde link zorunlu; hatırlatmada değil.
    if (t === 'invite' && !tutucular(body).includes('link')) throw hata.validation({ body: 'linkRequired' });
    return { subject, body };
  }
}
