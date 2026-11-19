// Şablonların iş kuralları (Faz 2 / 2.9). Sözleşme: frontend/packages/api/src/surveys.ts (templatesApi).
//
// Görünürlük (kullanıcı kararı 19 Kasım): her şablon "Yalnız ben" ya da "Herkese açık".
// Herkese açık şablonu kurumdaki herkes görür ve kullanır; gizli şablonu yalnız sahibi görür.
// Başkasının gizli şablonu "bulunamadı" (404) döner, var olduğu bile söylenmez.
// Veritabanında herkese açık = is_corporate; API'de scope 'corporate' / 'mine'.
//
// Kurallar:
//   1. Kaydetmek template.save ister (controller'da @RequirePermission). Yalnız KENDİ anketinden.
//   2. Şablon anketin açık sürümünün belgesinin tamamını taşır (sorular, metinler, ayarlar).
//   3. Bilgileri düzenlemek ve herkese açmak yalnız sahibinin işi.
//   4. Gizlemek ve silmek: sahibi; herkese açık şablonda süper yönetici de (uygunsuz içeriği
//      kaldırmak için). Görünür ama yetkisi yoksa 403.
//   5. Ad 1–80 karakter, aynı kapsamda (sahibinin gizli şablonları / herkese açık şablonlar)
//      Türkçe büyük/küçük harf duyarsız tekil: 409 TEMPLATE_EXISTS.
//   6. Silme kalıcı. Şablondan açılmış anketler etkilenmez (içerik ankete kopyalanmıştır).
//   7. Zaten herkese açıksa açmak / zaten gizliyse gizlemek: 409 TEMPLATE_STATE.
import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../../../audit/audit.service.js';
import type { AuditAction } from '../../../audit/audit-actions.js';
import { ApiError } from '../../../common/http/api-error.js';
import { squash, trLower } from '../../../common/text/text.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import type { SaveTemplateDto, TemplateInfoDto } from '../dto/template.dto.js';
import { belgeOf } from '../lib/survey-doc.js';
import { SurveysRepository } from '../repositories/surveys.repository.js';
import {
  TemplatesRepository,
  type TemplateDetailRow,
  type TemplateRow,
} from '../repositories/templates.repository.js';

const EN_UZUN_AD = 80;
const EN_UZUN_ACIKLAMA = 300;

const templateErrors = {
  notFound: () => new ApiError(HttpStatus.NOT_FOUND, 'TEMPLATE_NOT_FOUND'),
  surveyNotFound: () => new ApiError(HttpStatus.NOT_FOUND, 'SURVEY_NOT_FOUND'),
  forbidden: () => new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN'),
  exists: () => new ApiError(HttpStatus.CONFLICT, 'TEMPLATE_EXISTS'),
  state: () => new ApiError(HttpStatus.CONFLICT, 'TEMPLATE_STATE'),
  validation: (fields: Record<string, string>) =>
    new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', fields),
};

/** Sözleşmedeki TemplateSummary. */
export interface TemplateSummary {
  id: string;
  name: string;
  description: string;
  categoryId: string | null;
  /** corporate = herkese açık, mine = yalnız sahibi görür */
  scope: 'corporate' | 'mine';
  /** Şablonun sahibi isteği yapan kişi mi (düzenle / herkese aç yalnız sahibinde) */
  owned: boolean;
  questionCount: number;
  estimatedMinutes: number;
  suggestedPrivacy: 'anonymous' | 'named';
}

/** Sözleşmedeki TemplateDetail: özet + belge. */
export interface TemplateDetail extends TemplateSummary {
  sections: unknown[];
  welcomeText: string;
  thankYouText: string;
  settings: Record<string, unknown>;
}

@Injectable()
export class TemplatesService {
  constructor(
    private readonly repo: TemplatesRepository,
    private readonly surveys: SurveysRepository,
    private readonly audit: AuditService,
  ) {}

  async list(user: SessionUser): Promise<TemplateSummary[]> {
    return (await this.repo.list(user.tenantId, user.userId)).map((t) =>
      ozet(t, user),
    );
  }

  async get(user: SessionUser, id: string): Promise<TemplateDetail> {
    const t = await this.repo.visible(user.tenantId, user.userId, id);
    if (!t) throw templateErrors.notFound();
    return detay(t, user);
  }

  /** "Şablon olarak kaydet": kendi anketinin açık sürümünden kişisel şablon. */
  async save(
    user: SessionUser,
    dto: SaveTemplateDto,
    ip: string | null,
  ): Promise<TemplateSummary> {
    const anket = await this.surveys.acik(
      user.tenantId,
      user.userId,
      dto.surveyId,
    );
    if (!anket) throw templateErrors.surveyNotFound();
    const bilgi = await this.bilgi(user, dto);
    await this.adBos(user.tenantId, bilgi.name, { ownerId: user.userId });

    const doc = belgeOf(anket);
    const mode = doc.settings['privacy'] === 'named' ? 'named' : 'anonymous';
    const id = await this.repo.transaction(async (trx) => {
      const yeni = await this.repo.insert(trx, {
        tenantId: user.tenantId,
        userId: user.userId,
        name: bilgi.name,
        purpose: bilgi.description,
        categoryId: bilgi.categoryId,
        mode,
        doc,
        sourceVersionId: anket.version_id,
      });
      await this.gunluk(
        trx,
        user,
        'template.create',
        yeni,
        { name: bilgi.name, survey: anket.title },
        ip,
      );
      return yeni;
    });
    return ozet(
      (await this.repo.visible(user.tenantId, user.userId, id))!,
      user,
    );
  }

  async update(
    user: SessionUser,
    id: string,
    dto: TemplateInfoDto,
    ip: string | null,
  ): Promise<TemplateSummary> {
    const t = await this.yetkili(user, id, 'sahip');
    const bilgi = await this.bilgi(user, dto, t.category_id);
    await this.adBos(
      user.tenantId,
      bilgi.name,
      t.is_corporate ? { corporate: true } : { ownerId: t.owner_id! },
      id,
    );

    await this.repo.transaction(async (trx) => {
      await this.repo.update(trx, id, {
        name: bilgi.name,
        purpose: bilgi.description,
        categoryId: bilgi.categoryId,
      });
      await this.gunluk(
        trx,
        user,
        'template.update',
        id,
        { from: t.name, name: bilgi.name },
        ip,
      );
    });
    return ozet(
      (await this.repo.visible(user.tenantId, user.userId, id))!,
      user,
    );
  }

  async remove(
    user: SessionUser,
    id: string,
    ip: string | null,
  ): Promise<void> {
    const t = await this.yetkili(user, id, 'kaldir');
    await this.repo.transaction(async (trx) => {
      await this.repo.remove(trx, id);
      await this.gunluk(
        trx,
        user,
        'template.delete',
        id,
        { name: t.name, corporate: t.is_corporate },
        ip,
      );
    });
  }

  /** Herkese açar (yalnız sahibi). Herkese açık şablonlarda aynı ad varsa 409. */
  async promote(
    user: SessionUser,
    id: string,
    ip: string | null,
  ): Promise<TemplateSummary> {
    const t = await this.yetkili(user, id, 'sahip');
    if (t.is_corporate) throw templateErrors.state();
    await this.adBos(user.tenantId, t.name, { corporate: true }, id);
    await this.repo.transaction(async (trx) => {
      await this.repo.setPublic(trx, id, true);
      await this.gunluk(
        trx,
        user,
        'template.promote',
        id,
        { name: t.name },
        ip,
      );
    });
    return ozet(
      (await this.repo.visible(user.tenantId, user.userId, id))!,
      user,
    );
  }

  /**
   * Gizler: sahibi ya da süper yönetici. Şablon sahibinin "yalnız ben" listesine döner;
   * orada aynı adlı şablon varsa 409. Süper yönetici başkasınınkini gizlediyse artık göremez:
   * null (controller 204 döner); sahibi gizlediyse güncel özet.
   */
  async makePrivate(
    user: SessionUser,
    id: string,
    ip: string | null,
  ): Promise<TemplateSummary | null> {
    const t = await this.yetkili(user, id, 'kaldir');
    if (!t.is_corporate) throw templateErrors.state();
    await this.adBos(user.tenantId, t.name, { ownerId: t.owner_id! }, id);
    await this.repo.transaction(async (trx) => {
      await this.repo.setPublic(trx, id, false);
      await this.gunluk(
        trx,
        user,
        'template.makePrivate',
        id,
        { name: t.name, byOwner: t.owner_id === user.userId },
        ip,
      );
    });
    const guncel = await this.repo.visible(user.tenantId, user.userId, id);
    return guncel ? ozet(guncel, user) : null;
  }

  /* ---------- yardımcılar ---------- */

  /**
   * Görünür değilse 404; görünür ama yetkisi yoksa 403 (kural 3–4).
   *   sahip: yalnız sahibi · kaldir: sahibi, herkese açıksa süper yönetici de
   */
  private async yetkili(
    user: SessionUser,
    id: string,
    is: 'sahip' | 'kaldir',
  ): Promise<TemplateDetailRow> {
    const t = await this.repo.visible(user.tenantId, user.userId, id);
    if (!t) throw templateErrors.notFound();
    const sahibi = t.owner_id === user.userId;
    const izinli =
      is === 'sahip' ? sahibi : sahibi || (t.is_corporate && user.isSuperAdmin);
    if (!izinli) throw templateErrors.forbidden();
    return t;
  }

  /** Ad, açıklama ve kategori temizliği. Şablona zaten bağlı (sonradan pasif) kategori kalabilir. */
  private async bilgi(
    user: SessionUser,
    dto: TemplateInfoDto,
    mevcutKategori?: string | null,
  ): Promise<{ name: string; description: string; categoryId: string | null }> {
    const name = squash(dto.name);
    if (!name || name.length > EN_UZUN_AD)
      throw templateErrors.validation({ name: 'invalid' });
    const description = (dto.description ?? '')
      .trim()
      .slice(0, EN_UZUN_ACIKLAMA);
    const categoryId = dto.categoryId || null;
    if (
      categoryId &&
      categoryId !== mevcutKategori &&
      !(await this.surveys.aktifKategori(user.tenantId, categoryId))
    ) {
      throw templateErrors.validation({ categoryId: 'invalid' });
    }
    return { name, description, categoryId };
  }

  /** Aynı kapsamda aynı ad varsa 409 (kural 4). */
  private async adBos(
    tenantId: string,
    name: string,
    kapsam: { corporate: true } | { ownerId: string },
    haric?: string,
  ): Promise<void> {
    const n = trLower(name);
    if (
      (await this.repo.names(tenantId, kapsam, haric)).some(
        (t) => trLower(t.name) === n,
      )
    ) {
      throw templateErrors.exists();
    }
  }

  private gunluk(
    trx: Parameters<Parameters<TemplatesRepository['transaction']>[0]>[0],
    user: SessionUser,
    action: AuditAction,
    id: string,
    meta: Record<string, unknown>,
    ip: string | null,
  ) {
    return this.audit.append(trx, {
      tenantId: user.tenantId,
      actorId: user.userId,
      action,
      subjectType: 'template',
      subjectId: id,
      meta,
      ip,
    });
  }
}

function ozet(t: TemplateRow, user: SessionUser): TemplateSummary {
  return {
    id: t.id,
    name: t.name,
    description: t.purpose ?? '',
    categoryId: t.category_id,
    scope: t.is_corporate ? 'corporate' : 'mine',
    owned: t.owner_id === user.userId,
    questionCount: t.question_count,
    // Belgede süre yazılı değilse kaba tahmin: üç soru bir dakika (sahte API ile aynı).
    estimatedMinutes:
      t.estimated_minutes ?? Math.max(1, Math.round(t.question_count / 3)),
    suggestedPrivacy: t.suggested_mode,
  };
}

function detay(t: TemplateDetailRow, user: SessionUser): TemplateDetail {
  return {
    ...ozet(t, user),
    sections: t.definition.sections,
    welcomeText: t.definition.welcomeText,
    thankYouText: t.definition.thankYouText,
    settings: t.definition.settings,
  };
}
