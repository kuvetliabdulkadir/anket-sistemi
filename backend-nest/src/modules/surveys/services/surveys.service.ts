// Anket oluşturma, açma ve taslak kaydı (Faz 2 / Adım 2.3).
// Sözleşme: frontend/packages/api/src/surveys.ts (surveysApi.create/get/saveDraft).
//
// Kurallar:
//   1. Kişi yalnız KENDİ anketini açar ve kaydeder; başkasınınki "bulunamadı" (sahte API'deki K2).
//   2. Oluşturmak, kaydetmek, yayınlamak survey.create ister: controller'da @RequirePermission
//      (ortak PermissionGuard; Yapılacaklar 1.14: izin sunucuda).
//   3. Taslak tek belge (K1): kayıt belgenin tamamını yazar. Etag eskiyse 409 SURVEY_CONFLICT:
//      başka pencere ya da sekme arada kaydetmiş, üstüne yazılmaz.
//   4. Yayındaki sürüm (taslağı yok) kaydedilemez: 409 SURVEY_PUBLISHED, önce yeni sürüm.
//   5. Belgenin YAPISI her kayıtta denetlenir (survey-validate.ts); içerik eksikliği yayında.
//   6. Otomatik kayıt birkaç saniyede bir geliyor; her kayıt işlem günlüğüne YAZILMAZ
//      (günlük gürültüye boğulurdu). Oluşturma ve yayınlama yazılır.
//   7. Yayın (2.5): içerik kontrolü sunucuda (panelle aynı kurallar), eşik en az 5, üst sınır yok (K5).
import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../../../audit/audit.service.js';
import { ApiError } from '../../../common/http/api-error.js';
import { ESIK_EN_AZ, ESIK_TAVANI } from '../../../common/security/privacy-limits.js';
import { squash } from '../../../common/text/text.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import type { CreateSurveyDto, DraftDto } from '../dto/survey.dto.js';
import { belgeOf, bosBelge, durumAdi, etagCoz, etagOf, type SurveyDoc, type SurveyStatus } from '../lib/survey-doc.js';
import { belgeOzeti, yayinPlani } from '../lib/survey-publish.js';
import { sorunlar, yapiHatasi } from '../lib/survey-validate.js';
import { SurveysRepository, type SurveyRow } from '../repositories/surveys.repository.js';
import { TemplatesRepository } from '../repositories/templates.repository.js';

const EN_UZUN_BASLIK = 200;
/** Belgenin JSON hâli en çok bu kadar olabilir (veritabanını ve editörü korumak için). */
const EN_BUYUK_BELGE = 2 * 1024 * 1024;

const surveyErrors = {
  notFound: () => new ApiError(HttpStatus.NOT_FOUND, 'SURVEY_NOT_FOUND'),
  validation: (fields: Record<string, string>) =>
    new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', fields),
  conflict: () => new ApiError(HttpStatus.CONFLICT, 'SURVEY_CONFLICT'),
  published: () => new ApiError(HttpStatus.CONFLICT, 'SURVEY_PUBLISHED'),
  /** Yayın öncesi kontrolde hata var: ilk sorunun kodu ve toplam hata sayısı. */
  invalid: (issue: string, count: number) =>
    new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'SURVEY_INVALID', { issue, count: String(count) }),
  // Excel kaynağı (2.8) ertelendi: her zaman bulunamaz.
  templateNotFound: () => new ApiError(HttpStatus.NOT_FOUND, 'TEMPLATE_NOT_FOUND'),
  importNotFound: () => new ApiError(HttpStatus.NOT_FOUND, 'IMPORT_NOT_FOUND'),
};

/** Sözleşmedeki SurveyDraft. */
export interface SurveyDraft extends SurveyDoc {
  id: string;
  title: string;
  categoryId: string | null;
  status: SurveyStatus;
  version: number;
  published: boolean;
  etag: string;
  updatedAt: string;
}

@Injectable()
export class SurveysService {
  constructor(
    private readonly repo: SurveysRepository,
    private readonly templates: TemplatesRepository,
    private readonly audit: AuditService,
  ) {}

  async create(user: SessionUser, dto: CreateSurveyDto, ip: string | null): Promise<{ id: string }> {
    const title = this.baslik(dto.title);
    const categoryId = await this.kategori(user.tenantId, dto.categoryId);

    let doc: SurveyDoc;
    switch (dto.source.kind) {
      case 'blank': {
        // Karşılama/teşekkür metni Ayarlar → Doldurma ekranı'ndan; kaydedilmemişse sabit varsayılan.
        doc = bosBelge();
        const m = await this.repo.varsayilanMetinler(user.tenantId);
        if (m.welcome) doc.welcomeText = m.welcome;
        if (m.thanks) doc.thankYouText = m.thanks;
        break;
      }
      case 'copy': {
        // Yalnız kendi anketinden kopyalanır; açık sürümün içeriği alınır.
        const kaynak = await this.repo.acik(user.tenantId, user.userId, dto.source.surveyId ?? '');
        if (!kaynak) throw surveyErrors.notFound();
        doc = structuredClone(belgeOf(kaynak));
        break;
      }
      case 'template': {
        // Görünür şablon (kurumsal ya da kendi); içerik ankete kopyalanır (2.9).
        const sablon = await this.templates.visible(user.tenantId, user.userId, dto.source.templateId ?? '');
        if (!sablon) throw surveyErrors.templateNotFound();
        doc = structuredClone(sablon.definition);
        break;
      }
      case 'import':
        // Excel'den soru aktarma ertelendi (2.8, 19 Kasım); panel bu kaynağı göstermiyor.
        throw surveyErrors.importNotFound();
    }

    const reportAccess = dto.reportAccess ?? 'standard';
    return { id: await this.yaz(user, { title, categoryId, doc, source: dto.source.kind, reportAccess }, ip) };
  }

  /**
   * Anketlerim → Kopyala (2.7): "… (kopya)" başlıklı yeni taslak. Kategori pasife alınmışsa
   * kopya kategorisiz açılır (pasif kategoriye yeni anket bağlanmaz).
   */
  async duplicate(user: SessionUser, id: string, ip: string | null): Promise<{ id: string }> {
    const kaynak = await this.repo.acik(user.tenantId, user.userId, id);
    if (!kaynak) throw surveyErrors.notFound();
    const title = `${kaynak.title} (kopya)`.slice(0, EN_UZUN_BASLIK);
    const categoryId =
      kaynak.category_id && (await this.repo.aktifKategori(user.tenantId, kaynak.category_id)) ? kaynak.category_id : null;
    // Kopya kaynağın rapor erişim modunu alır (gizli anketin kopyası açık doğmasın); liste kopyalanmaz.
    return {
      id: await this.yaz(
        user,
        { title, categoryId, doc: structuredClone(belgeOf(kaynak)), source: 'duplicate', reportAccess: kaynak.report_access },
        ip,
      ),
    };
  }

  /** Yeni anketi ve v1 taslağını yazar, oluşturmayı günlüğe kaydeder. */
  private yaz(
    user: SessionUser,
    v: {
      title: string;
      categoryId: string | null;
      doc: SurveyDoc;
      source: string;
      reportAccess: 'standard' | 'restricted';
    },
    ip: string | null,
  ): Promise<string> {
    return this.repo.transaction(async (trx) => {
      const yeni = await this.repo.olustur(trx, {
        tenantId: user.tenantId,
        ownerId: user.userId,
        title: v.title,
        categoryId: v.categoryId,
        doc: v.doc,
        reportAccess: v.reportAccess,
      });
      await this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'survey.create',
        subjectType: 'survey',
        subjectId: yeni,
        meta: { title: v.title, source: v.source, reportAccess: v.reportAccess },
        ip,
      });
      return yeni;
    });
  }

  async get(user: SessionUser, id: string): Promise<SurveyDraft> {
    const r = await this.repo.acik(user.tenantId, user.userId, id);
    if (!r) throw surveyErrors.notFound();
    return taslakOf(r);
  }

  async saveDraft(user: SessionUser, id: string, dto: DraftDto): Promise<{ etag: string; savedAt: string }> {
    const r = await this.repo.acik(user.tenantId, user.userId, id);
    if (!r) throw surveyErrors.notFound();
    if (r.version_state !== 'draft') throw surveyErrors.published();

    // Etag başka sürüme aitse ya da bozuksa: çakışma (eski pencere).
    const e = etagCoz(dto.etag);
    if (!e || e.no !== r.no) throw surveyErrors.conflict();

    const title = this.baslik(dto.title);
    const categoryId = await this.kategori(user.tenantId, dto.categoryId, r.category_id);
    // Taslak eksik olabilir ama bozuk olamaz (2.4): bozuk yerin yolu döner.
    const bozukYer = yapiHatasi(dto.sections);
    if (bozukYer) throw surveyErrors.validation({ sections: bozukYer });
    const doc: SurveyDoc = {
      subtitle: squash(dto.subtitle),
      welcomeText: dto.welcomeText.trim(),
      thankYouText: dto.thankYouText.trim(),
      settings: dto.settings,
      sections: dto.sections,
    };
    if (JSON.stringify(doc).length > EN_BUYUK_BELGE) throw surveyErrors.validation({ sections: 'tooLarge' });

    return this.repo.transaction(async (trx) => {
      const yazildi = await this.repo.taslakYaz(trx, r.version_id, e.rev, doc);
      if (!yazildi) throw surveyErrors.conflict();
      await this.repo.basligiYaz(trx, r.id, title, categoryId);
      return { etag: etagOf(r.no, yazildi.draft_rev), savedAt: yazildi.updated_at.toISOString() };
    });
  }

  /**
   * Yayınlama (2.5): içerik kontrolü → belge tablolara açılır, değişmez anlık görüntü ve özeti
   * yazılır, sürüm yayına alınır. Zaten yayındaysa aynı görünümü döner (çift tıklama zararsız).
   */
  async publish(user: SessionUser, id: string, ip: string | null): Promise<SurveyDraft> {
    const r = await this.repo.acik(user.tenantId, user.userId, id);
    if (!r) throw surveyErrors.notFound();
    if (r.version_state !== 'draft') return taslakOf(r);

    const doc = r.draft_doc ?? bosBelge();
    const bozukYer = yapiHatasi(doc.sections);
    if (bozukYer) throw surveyErrors.validation({ sections: bozukYer });
    const taban = Math.max(ESIK_EN_AZ, (await this.repo.esikTabani(user.tenantId)) ?? ESIK_EN_AZ);
    const photoMax = await this.repo.fotoSiniri(user.tenantId);
    const hatalar = sorunlar(doc, { thresholdFloor: taban, thresholdMax: ESIK_TAVANI, photoMax }).filter((s) => s.level === 'error');
    if (hatalar.length) throw surveyErrors.invalid(hatalar[0]!.code, hatalar.length);

    const plan = yayinPlani(doc.sections);
    await this.repo.transaction(async (trx) => {
      // Okunan belge hâlâ en son kayıt mı: arada kaydedildiyse eski içerik yayınlanmaz.
      const rev = await this.repo.taslagiKilitle(trx, r.version_id);
      if (rev !== r.draft_rev) throw surveyErrors.conflict();
      const soy = await this.repo.soyHatlari(trx, r.id);
      await this.repo.yayinla(trx, { surveyId: r.id, versionId: r.version_id, plan, soy, doc, ozet: belgeOzeti(doc) });
      await this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'survey.publish',
        subjectType: 'survey',
        subjectId: r.id,
        meta: { title: r.title, version: r.no, questions: plan.sorular.length },
        ip,
      });
    });
    return this.get(user, id);
  }

  /**
   * Yeni sürüm (2.6): yayındaki sürümün içeriğinden v+1 taslağı açılır. Eski gönderimler eski
   * sürümle sürer. Taslak zaten varsa onu döner; aynı anda iki istek gelirse veritabanındaki
   * "anket başına tek taslak" kuralı ikincisini durdurur, o da var olan taslağı alır.
   */
  async newVersion(user: SessionUser, id: string, ip: string | null): Promise<SurveyDraft> {
    const r = await this.repo.acik(user.tenantId, user.userId, id);
    if (!r) throw surveyErrors.notFound();
    if (r.version_state === 'draft') return taslakOf(r);

    try {
      await this.repo.transaction(async (trx) => {
        await this.repo.yeniSurumAc(trx, { surveyId: r.id, parentId: r.version_id, no: r.no + 1, doc: belgeOf(r) });
        await this.audit.append(trx, {
          tenantId: user.tenantId,
          actorId: user.userId,
          action: 'survey.newVersion',
          subjectType: 'survey',
          subjectId: r.id,
          meta: { title: r.title, version: r.no + 1 },
          ip,
        });
      });
    } catch (e) {
      if (!(typeof e === 'object' && e !== null && (e as { code?: string }).code === '23505')) throw e;
    }
    return this.get(user, id);
  }

  /* ---------- yardımcılar ---------- */

  private baslik(ham: string): string {
    const t = squash(ham);
    if (!t) throw surveyErrors.validation({ title: 'required' });
    if (t.length > EN_UZUN_BASLIK) throw surveyErrors.validation({ title: 'tooLong' });
    return t;
  }

  /**
   * Kategori: boş olabilir; doluysa kurumun aktif kategorisi olmalı. Ankete zaten bağlı
   * kategori sonradan pasife alınmışsa taslak yine kaydedilebilir (kullanıcı kilitlenmesin).
   */
  private async kategori(tenantId: string, id: string | null | undefined, mevcut?: string | null): Promise<string | null> {
    if (!id) return null;
    if (id === mevcut) return id;
    if (!(await this.repo.aktifKategori(tenantId, id))) throw surveyErrors.validation({ categoryId: 'invalid' });
    return id;
  }
}

function taslakOf(r: SurveyRow): SurveyDraft {
  const doc = belgeOf(r);
  return {
    id: r.id,
    title: r.title,
    subtitle: doc.subtitle,
    categoryId: r.category_id,
    status: durumAdi(r.state),
    version: r.no,
    published: r.version_state !== 'draft',
    etag: etagOf(r.no, r.draft_rev),
    welcomeText: doc.welcomeText,
    thankYouText: doc.thankYouText,
    settings: doc.settings,
    sections: doc.sections,
    updatedAt: r.updated_at.toISOString(),
  };
}
