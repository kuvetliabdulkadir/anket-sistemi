// Mesaj şablonlarının iş kuralları. Sözleşme: frontend/packages/api/src/settings.ts
//
// Yetki: "Mesaj şablonlarını yönet" (messageTemplates.manage) — Ayarlar'ın diğer
// sekmelerinden farklı olarak süper admin şartı YOK; şablonları gönderimi yapan ekip
// yönetiyor (tasarım 7.9).
//
// Dört kural:
//   1. Metin yer tutucu içerir: {ad} {anket_adi} {son_tarih} {link}. Tanınmayan yer
//      tutucu reddedilir — gönderimde "{isim}" diye giden bir SMS kimseye yardım etmez.
//   2. Davet şablonunda {link} ZORUNLU: linksiz davet anlamsız.
//   3. Kanal + tür başına tek varsayılan; varsayılan şablon silinemez. Silebilmek için
//      önce varsayılanlığı kaldırmak gerekir (tek şablonlu kurum kilitlenmesin).
//   4. Kullanılmış şablon silinmez, pasife alınır: gönderim geçmişi hangi metnin
//      gittiğini kaybetmemeli.
import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../../audit/audit.service.js';
import { ApiError } from '../../common/api-error.js';
import { squash } from '../../common/text.js';
import type { SessionUser } from '../auth/auth.repository.js';
import { PermissionsService } from '../auth/permissions.service.js';
import type { TemplateDto } from './dto/template.dto.js';
import { TemplatesRepository, type TemplateRow } from './templates.repository.js';

/** Şablon metninde kullanılabilen yer tutucular. */
const YER_TUTUCULAR = ['ad', 'anket_adi', 'son_tarih', 'link'] as const;

/** SMS tek parça sınırı 160 karakter; yer tutucular dolunca metin uzar, bu yüzden uyarı
 *  değil sınır koymuyoruz — yalnız üst sınır (veritabanını ve sağlayıcıyı korumak için). */
const EN_FAZLA_UZUNLUK = 1000;

const MANAGE = 'messageTemplates.manage';

const templateErrors = {
  forbidden: () => new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN', { permission: MANAGE }),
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
}

@Injectable()
export class TemplatesService {
  constructor(
    private readonly repo: TemplatesRepository,
    private readonly perms: PermissionsService,
    private readonly audit: AuditService,
  ) {}

  async list(user: SessionUser): Promise<MessageTemplateFull[]> {
    await this.yetki(user);
    const rows = await this.repo.list(user.tenantId, user.userId);
    return rows.map((r) => this.sablon(r));
  }

  async create(
    user: SessionUser,
    dto: TemplateDto,
    ip: string | null,
  ): Promise<MessageTemplateFull> {
    await this.yetki(user);
    const veri = this.dogrula(dto);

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
    await this.yetki(user);
    const mevcut = await this.sahiplik(user, id);
    const veri = this.dogrula(dto);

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
    await this.yetki(user);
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
    await this.yetki(user);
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
    await this.yetki(user);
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

  // --- Yardımcılar ---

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
    };
  }

  private dogrula(dto: TemplateDto): {
    name: string;
    kind: string;
    channel: string;
    body: string;
    corporate: boolean;
  } {
    const name = squash(dto.name);
    const body = dto.text.trim();
    if (!name) throw templateErrors.validation({ name: 'required' });
    if (!body) throw templateErrors.validation({ text: 'required' });
    if (body.length > EN_FAZLA_UZUNLUK) throw templateErrors.validation({ text: 'tooLong' });

    // Tanınmayan yer tutucu: gönderimde çözülmeyeceği için metinde ham kalır.
    const bulunanlar = [...body.matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]!);
    const tanimsiz = bulunanlar.find((x) => !YER_TUTUCULAR.includes(x as never));
    if (tanimsiz) throw templateErrors.validation({ text: `unknownPlaceholder:${tanimsiz}` });

    // Davet metninde link zorunlu; hatırlatma ve devralma metninde değil.
    if (dto.kind === 'invite' && !bulunanlar.includes('link')) {
      throw templateErrors.validation({ text: 'linkRequired' });
    }

    return { name, kind: dto.kind, channel: dto.channel, body, corporate: dto.corporate };
  }

  private async yetki(user: SessionUser): Promise<void> {
    if (user.isSuperAdmin) return;
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
    if (!yetki.permissions.includes(MANAGE)) throw templateErrors.forbidden();
  }
}
