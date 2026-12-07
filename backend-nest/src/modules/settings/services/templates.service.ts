// Mesaj şablonlarının iş kuralları. Sözleşme: frontend/packages/api/src/settings.ts
//
// Yetki: "Mesaj şablonlarını yönet" (messageTemplates.manage) — Ayarlar'ın diğer
// sekmelerinden farklı olarak süper admin şartı YOK; şablonları gönderimi yapan ekip
// yönetiyor (tasarım 7.9).
//
// Dört kural:
//   1. Metin yer tutucu içerir (liste: messaging/lib/placeholders.ts; olay alanı yalnız "mesajda kullan"
//      açıksa). Tanınmayan yer
//      tutucu reddedilir — gönderimde "{isim}" diye giden bir SMS kimseye yardım etmez.
//   2. Davet şablonunda {link} ZORUNLU: linksiz davet anlamsız.
//   3. Kanal + tür başına tek varsayılan; varsayılan şablon silinemez. Silebilmek için
//      önce varsayılanlığı kaldırmak gerekir (tek şablonlu kurum kilitlenmesin).
//   4. Kullanılmış şablon silinmez, pasife alınır: gönderim geçmişi hangi metnin
//      gittiğini kaybetmemeli.
//   5. WhatsApp şablonu Meta'daki adı + diliyle kaydedilir; onay durumu elle seçilmez, kaydederken
//      ve "Yenile"de Meta'dan sorulur (5.10c). Sorulamazsa 'pending' (kuyruk onaysızla göndermez).
import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../../../audit/audit.service.js';
import { ApiError } from '../../../common/http/api-error.js';
import { squash } from '../../../common/text/text.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { WhatsappTemplateStatusService } from '../../messaging/services/whatsapp-template-status.service.js';
import { asilAd, tanimsizBul, tutucular } from '../../messaging/lib/placeholders.js';
import { MessageFieldsRepository } from '../../messaging/repositories/message-fields.repository.js';
import type { TemplateDto } from '../dto/template.dto.js';
import { TemplatesRepository, type TemplateRow } from '../repositories/templates.repository.js';

/** SMS tek parça sınırı 160 karakter; yer tutucular dolunca metin uzar, bu yüzden uyarı
 *  değil sınır koymuyoruz — yalnız üst sınır (veritabanını ve sağlayıcıyı korumak için). */
const EN_FAZLA_UZUNLUK = 1000;
/** E-posta gövdesi daha uzun olabilir (SMS parçası yok). */
const EPOSTA_EN_FAZLA = 4000;

/** Meta şablon adı: küçük harf, rakam, alt çizgi. Dil: tr, en_US … */
const WA_AD = /^[a-z0-9_]{1,512}$/;
const WA_DIL = /^[a-z]{2}(_[A-Z]{2})?$/;


const templateErrors = {
  notFound: () => new ApiError(HttpStatus.NOT_FOUND, 'TEMPLATE_NOT_FOUND'),
  /** Varsayılan şablon silinemez: önce başka bir şablon varsayılan yapılır. */
  isDefault: () => new ApiError(HttpStatus.CONFLICT, 'TEMPLATE_DEFAULT'),
  validation: (fields: Record<string, string>) =>
    new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', fields),
};

/** Sözleşmedeki MessageTemplateFull. */
export interface MessageTemplateFull {
  id: string;
  name: string;
  kind: string;
  channel: string;
  text: string;
  corporate: boolean;
  isDefault: boolean;
  updatedAt: string;
  updatedBy: string;
  /** WhatsApp şablonunda dolu; SMS'te null. */
  waTemplateName: string | null;
  waLang: string | null;
  waApproval: 'approved' | 'pending' | 'rejected' | 'not_found' | null;
  /** E-posta şablonunda konu; diğerlerinde null. */
  subject: string | null;
}

@Injectable()
export class TemplatesService {
  constructor(
    private readonly repo: TemplatesRepository,
    private readonly audit: AuditService,
    private readonly waOnay: WhatsappTemplateStatusService,
    private readonly alanlar: MessageFieldsRepository,
  ) {}

  async list(user: SessionUser): Promise<MessageTemplateFull[]> {
    const rows = await this.repo.list(user.tenantId, user.userId);
    return rows.map((r) => this.sablon(r));
  }

  async create(
    user: SessionUser,
    dto: TemplateDto,
    ip: string | null,
  ): Promise<MessageTemplateFull> {
    const veri = await this.onayli(user, this.dogrula(dto, await this.alanKodlari(user)));

    const id = await this.repo.transaction(async (trx) => {
      const yeni = await this.repo.insert(trx, user.tenantId, { ...veri, userId: user.userId });
      await this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'messageTemplate.create',
        subjectType: 'messageTemplate',
        subjectId: yeni,
        meta: { name: veri.name, kind: veri.kind, channel: veri.channel },
        ip,
      });
      return yeni;
    });

    return (await this.byId(user, id))!;
  }

  async update(
    user: SessionUser,
    id: string,
    dto: TemplateDto,
    ip: string | null,
  ): Promise<MessageTemplateFull> {
    const mevcut = await this.sahiplik(user, id);
    const veri = await this.onayli(user, this.dogrula(dto, await this.alanKodlari(user)));

    await this.repo.transaction(async (trx) => {
      await this.repo.update(trx, id, { ...veri, userId: user.userId });
      await this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'messageTemplate.update',
        subjectType: 'messageTemplate',
        subjectId: id,
        meta: {
          name: veri.name,
          // Metin değişti mi: metnin kendisi günlüğe yazılmaz, uzun ve gereksiz.
          textChanged: mevcut.body !== veri.body,
        },
        ip,
      });
    });

    return (await this.byId(user, id))!;
  }

  /** Varsayılan şablon silinemez; kullanılmış şablon pasife alınır. */
  async remove(user: SessionUser, id: string, ip: string | null): Promise<void> {
    const mevcut = await this.sahiplik(user, id);
    if (mevcut.is_default) throw templateErrors.isDefault();

    const kullanilmis = await this.repo.used(user.tenantId, id);

    await this.repo.transaction(async (trx) => {
      if (kullanilmis) await this.repo.deactivate(trx, id);
      else await this.repo.remove(trx, id);

      await this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'messageTemplate.delete',
        subjectType: 'messageTemplate',
        subjectId: id,
        meta: { name: mevcut.name, mode: kullanilmis ? 'passive' : 'deleted' },
        ip,
      });
    });
  }

  /** Kanal + tür başına tek varsayılan: eskisi düşer, yenisi işaretlenir. */
  async setDefault(user: SessionUser, id: string, ip: string | null): Promise<void> {
    const mevcut = await this.sahiplik(user, id);
    // Kişisel şablon varsayılan olamaz: varsayılanı herkes kullanacak.
    if (!mevcut.corporate) throw templateErrors.validation({ corporate: 'required' });

    await this.repo.transaction(async (trx) => {
      await this.repo.setDefault(trx, user.tenantId, id, mevcut.channel, mevcut.kind);
      await this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'messageTemplate.setDefault',
        subjectType: 'messageTemplate',
        subjectId: id,
        meta: { name: mevcut.name, kind: mevcut.kind, channel: mevcut.channel },
        ip,
      });
    });
  }

  /** Varsayılanlığı kaldırır: işaret düşer, şablon silinebilir hale gelir. */
  async clearDefault(user: SessionUser, id: string, ip: string | null): Promise<void> {
    const mevcut = await this.sahiplik(user, id);
    // Zaten varsayılan değilse yapacak bir şey yok; tekrar çağrılması hata değil.
    if (!mevcut.is_default) return;

    await this.repo.transaction(async (trx) => {
      await this.repo.clearDefault(trx, id);
      await this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'messageTemplate.clearDefault',
        subjectType: 'messageTemplate',
        subjectId: id,
        meta: { name: mevcut.name, kind: mevcut.kind, channel: mevcut.channel },
        ip,
      });
    });
  }

  /** WhatsApp şablonunun onay durumunu Meta'dan yeniden sorar ("Yenile"). Sorulamazsa eskisi kalır. */
  async refreshWaStatus(user: SessionUser, id: string): Promise<MessageTemplateFull> {
    const mevcut = await this.sahiplik(user, id);
    if (mevcut.channel !== 'whatsapp' || !mevcut.wa_template_name) {
      throw templateErrors.validation({ channel: 'whatsapp' });
    }
    const onay = await this.waOnay.sor(user.tenantId, mevcut.wa_template_name, mevcut.wa_lang);
    if (onay && onay !== mevcut.wa_approval) {
      await this.repo.transaction((trx) => this.repo.setWaApproval(trx, id, onay));
    }
    return (await this.byId(user, id))!;
  }

  // --- Yardımcılar ---

  /** Kurumun mesaja açık olay alanı kodları. */
  private alanKodlari(user: SessionUser): Promise<string[]> {
    return this.alanlar.kodlar(user.tenantId);
  }

  /** WhatsApp şablonuysa onay durumunu Meta'dan ekler; SMS'te null. */
  private async onayli<T extends { channel: string; waTemplateName: string | null; waLang: string }>(
    user: SessionUser,
    veri: T,
  ): Promise<T & { waApproval: string | null }> {
    if (veri.channel !== 'whatsapp' || !veri.waTemplateName) return { ...veri, waApproval: null };
    const onay = await this.waOnay.sor(user.tenantId, veri.waTemplateName, veri.waLang);
    return { ...veri, waApproval: onay ?? 'pending' };
  }

  private async byId(user: SessionUser, id: string): Promise<MessageTemplateFull | null> {
    const row = await this.repo.byId(user.tenantId, id);
    return row ? this.sablon(row) : null;
  }

  /** Kayıt var mı ve kullanıcı ona dokunabilir mi (kişisel şablon yalnız sahibinin). */
  private async sahiplik(user: SessionUser, id: string): Promise<TemplateRow> {
    const row = await this.repo.byId(user.tenantId, id);
    if (!row) throw templateErrors.notFound();
    if (!row.corporate && row.created_by !== user.userId) throw templateErrors.notFound();
    return row;
  }

  private sablon(r: TemplateRow): MessageTemplateFull {
    return {
      id: r.id,
      name: r.name,
      kind: r.kind,
      channel: r.channel,
      text: r.body,
      corporate: r.corporate,
      isDefault: r.is_default,
      updatedAt: r.updated_at.toISOString(),
      // Eski kayıtlarda güncelleyen bilinmiyor olabilir.
      updatedBy: r.updated_by_name ?? 'Sistem',
      waTemplateName: r.channel === 'whatsapp' ? r.wa_template_name : null,
      waLang: r.channel === 'whatsapp' ? r.wa_lang : null,
      waApproval:
        r.channel === 'whatsapp' ? ((r.wa_approval as MessageTemplateFull['waApproval']) ?? 'pending') : null,
      subject: r.channel === 'email' ? r.subject : null,
    };
  }

  private dogrula(dto: TemplateDto, alanKodlari: readonly string[]): {
    name: string;
    kind: string;
    channel: string;
    body: string;
    corporate: boolean;
    waTemplateName: string | null;
    waLang: string;
    subject: string | null;
  } {
    const name = squash(dto.name);
    const body = dto.text.trim();
    const eposta = dto.channel === 'email';
    if (!name) throw templateErrors.validation({ name: 'required' });
    if (!body) throw templateErrors.validation({ text: 'required' });
    // Devralma kodu e-postayla gitmez (yer tutucu denetiminden önce: açık hata)
    if (eposta && dto.kind === 'takeover') throw templateErrors.validation({ kind: 'emailTakeover' });
    if (body.length > (eposta ? EPOSTA_EN_FAZLA : EN_FAZLA_UZUNLUK)) throw templateErrors.validation({ text: 'tooLong' });

    // Tanınmayan yer tutucu: gönderimde çözülmeyeceği için metinde ham kalır.
    const bulunanlar = tutucular(body);
    const tanimsiz = tanimsizBul(body, alanKodlari);
    if (tanimsiz) throw templateErrors.validation({ text: `unknownPlaceholder:${tanimsiz}` });

    // E-posta: konu zorunlu, aynı yer tutucular; devralma kodu e-postayla gitmez
    let subject: string | null = null;
    if (eposta) {
      subject = squash(dto.subject ?? '');
      if (!subject) throw templateErrors.validation({ subject: 'required' });
      const konuTanimsiz = tutucular(subject).find(
        (x) => tanimsizBul(`{${x}}`, alanKodlari) !== undefined || asilAd(x) === 'link',
      );
      if (konuTanimsiz) throw templateErrors.validation({ subject: `unknownPlaceholder:${konuTanimsiz}` });
    }

    // Davet metninde link zorunlu; hatırlatma ve devralma metninde değil.
    if (dto.kind === 'invite' && !bulunanlar.includes('link')) {
      throw templateErrors.validation({ text: 'linkRequired' });
    }

    // WhatsApp: Meta'daki şablon adı zorunlu, dil biçimi denetlenir
    let waTemplateName: string | null = null;
    let waLang = 'tr';
    if (dto.channel === 'whatsapp') {
      waTemplateName = (dto.waTemplateName ?? '').trim();
      waLang = (dto.waLang ?? '').trim() || 'tr';
      const f: Record<string, string> = {};
      if (!waTemplateName) f.waTemplateName = 'required';
      else if (!WA_AD.test(waTemplateName)) f.waTemplateName = 'format';
      if (!WA_DIL.test(waLang)) f.waLang = 'format';
      if (Object.keys(f).length) throw templateErrors.validation(f);
    }

    return {
      name,
      kind: dto.kind,
      channel: dto.channel,
      body,
      corporate: dto.corporate,
      waTemplateName,
      waLang,
      subject,
    };
  }

}
