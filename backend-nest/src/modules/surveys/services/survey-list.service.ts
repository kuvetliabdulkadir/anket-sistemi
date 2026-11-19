// Anketlerim (Faz 2 / 2.7): süzgeçli liste, detay, arşiv, yumuşak silme.
// Sözleşme: frontend/packages/api/src/surveyList.ts. Kopyalama anket OLUŞTURMA işi olduğu için
// SurveysService'te (duplicate); burada yalnız listeleme ve durum geçişleri var.
//
// Durum geçişleri (sahte API ile aynı; uygun olmayan durum 409 SURVEY_STATE):
//   arşivle        : Tamamlandı → Arşiv   (toplu; uygun olmayanlar atlanır, sayı döner)
//   arşivden çıkar : Arşiv → Tamamlandı
//   sil            : yalnız Taslak; kalıcı değil, deleted_at (K6)
// Uzat / bitir / planı iptal / hatırlat gönderime bağlı → Faz 3.
import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../../../audit/audit.service.js';
import { ESIK_EN_AZ } from '../../../common/security/privacy-limits.js';
import { ApiError } from '../../../common/http/api-error.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import type { SurveySearchDto } from '../dto/survey-list.dto.js';
import { durumAdi } from '../lib/survey-doc.js';
import {
  DONEM_GUN,
  sekmeSatirlari,
  sekmeSayilari,
  type SurveySummary,
  type SurveyTab,
} from '../lib/survey-list.js';
import {
  SurveyListRepository,
  type ListRow,
} from '../repositories/survey-list.repository.js';

const listErrors = {
  notFound: () => new ApiError(HttpStatus.NOT_FOUND, 'SURVEY_NOT_FOUND'),
  wrongState: () => new ApiError(HttpStatus.CONFLICT, 'SURVEY_STATE'),
};

/** Sözleşmedeki SurveyDetail. */
export interface SurveyDetail extends SurveySummary {
  subtitle: string;
  threshold: number;
  publishedAt: string | null;
  versions: { version: number; publishedAt: string | null }[];
}

@Injectable()
export class SurveyListService {
  constructor(
    private readonly repo: SurveyListRepository,
    private readonly audit: AuditService,
  ) {}

  /** Kişinin bütün anketleri (arşiv dahil), son değişiklik en üstte (sahte API ile aynı). */
  async list(user: SessionUser): Promise<SurveySummary[]> {
    const satirlar = (await this.repo.satirlar(user.tenantId, user.userId)).map(
      ozet,
    );
    return satirlar.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async search(
    user: SessionUser,
    q: SurveySearchDto,
  ): Promise<{ items: SurveySummary[]; counts: Record<SurveyTab, number> }> {
    const satirlar = (
      await this.repo.satirlar(user.tenantId, user.userId, {
        q: q.q?.trim() || undefined,
        privacy: q.privacy,
        categoryId: q.categoryId,
        sinceDays:
          q.period && q.period !== 'all' ? DONEM_GUN[q.period] : undefined,
      })
    ).map(ozet);
    return {
      items: sekmeSatirlari(satirlar, q.status ?? 'all', q.sort ?? 'updated'),
      counts: sekmeSayilari(satirlar),
    };
  }

  async detail(user: SessionUser, id: string): Promise<SurveyDetail> {
    const r = await this.bul(user, id);
    const surumler = await this.repo.surumler(r.id);
    const sonYayin = surumler.find((v) => v.published_at)?.published_at ?? null;
    return {
      ...ozet(r),
      subtitle: r.subtitle ?? '',
      threshold: r.threshold ?? 5,
      publishedAt: sonYayin?.toISOString() ?? null,
      versions: surumler.map((v) => ({
        version: v.no,
        publishedAt: v.published_at?.toISOString() ?? null,
      })),
    };
  }

  /** Toplu arşiv: yalnız Tamamlandı durumundakiler; diğerleri sessizce atlanır. */
  async archive(
    user: SessionUser,
    ids: string[],
    ip: string | null,
  ): Promise<{ count: number }> {
    return this.repo.transaction(async (trx) => {
      const degisen = await this.repo.durumDegistir(trx, {
        tenantId: user.tenantId,
        ownerId: user.userId,
        ids,
        from: 'closed',
        to: 'archived',
      });
      for (const id of degisen)
        await this.kaydet(trx, user, 'survey.archive', id, ip);
      return { count: degisen.length };
    });
  }

  async unarchive(
    user: SessionUser,
    id: string,
    ip: string | null,
  ): Promise<void> {
    await this.bul(user, id);
    await this.repo.transaction(async (trx) => {
      const degisen = await this.repo.durumDegistir(trx, {
        tenantId: user.tenantId,
        ownerId: user.userId,
        ids: [id],
        from: 'archived',
        to: 'closed',
      });
      if (!degisen.length) throw listErrors.wrongState();
      await this.kaydet(trx, user, 'survey.unarchive', id, ip);
    });
  }

  /** Yalnız taslak silinir; kalıcı değil (K6), rapor geçmişi olan anket zaten taslak değildir. */
  async remove(
    user: SessionUser,
    id: string,
    ip: string | null,
  ): Promise<void> {
    await this.bul(user, id);
    await this.repo.transaction(async (trx) => {
      if (!(await this.repo.sil(trx, user.tenantId, user.userId, id)))
        throw listErrors.wrongState();
      await this.kaydet(trx, user, 'survey.delete', id, ip);
    });
  }

  /* ---------- yardımcılar ---------- */

  private async bul(user: SessionUser, id: string): Promise<ListRow> {
    if (!/^\d+$/.test(id)) throw listErrors.notFound();
    const r = (await this.repo.satirlar(user.tenantId, user.userId, {}, id))[0];
    if (!r) throw listErrors.notFound();
    return r;
  }

  private kaydet(
    trx: Parameters<Parameters<SurveyListRepository['transaction']>[0]>[0],
    user: SessionUser,
    action: 'survey.archive' | 'survey.unarchive' | 'survey.delete',
    id: string,
    ip: string | null,
  ) {
    return this.audit.append(trx, {
      tenantId: user.tenantId,
      actorId: user.userId,
      action,
      subjectType: 'survey',
      subjectId: id,
      meta: {},
      ip,
    });
  }
}

/**
 * Veritabanı satırı → sözleşmedeki liste satırı. Katılım, son gün ve plan gönderimlerden (3.7).
 * Kilit (K16): anonim ve tamamlanan eşik altındaysa sayılar hiç gönderilmez.
 */
function ozet(r: ListRow): SurveySummary {
  const anonim = r.privacy !== 'named';
  const basladi = ['live', 'closed', 'archived'].includes(r.state);
  const locked =
    basladi &&
    anonim &&
    r.completed < Math.max(ESIK_EN_AZ, r.threshold ?? ESIK_EN_AZ);
  return {
    id: r.id,
    title: r.title,
    categoryId: r.category_id,
    status: durumAdi(r.state),
    version: r.no,
    questionCount: r.question_count,
    privacy: r.privacy === 'named' ? 'named' : 'anonymous',
    participation:
      r.has_wave && !locked
        ? { invited: r.invited, completed: r.completed }
        : null,
    locked,
    deadline: r.deadline?.toISOString() ?? null,
    scheduledAt:
      r.state === 'scheduled' ? (r.scheduled_at?.toISOString() ?? null) : null,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  };
}
