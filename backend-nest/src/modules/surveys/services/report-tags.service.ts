// Rapor etiketlerinin kuralları (2.10). Sözleşme: frontend/packages/api/src/settings.ts (reportTagsApi).
//
// Ayarlar ekranı: yalnız süper yönetici (controller'da @RequireSuperAdmin). Anket düzenleyicideki
// "+ Yeni etiket": anket oluşturabilen herkes (ensure; survey-meta.controller.ts).
// Kurallar:
//   1. Ad 1–30 karakter, ilk harf büyük kaydedilir. Kurumda tekil (pasifler dahil); Türkçe karakter
//      ve harf büyüklüğü farkı yok sayılır ("Bağımlılık" = "bagimlilik"; text.ts fold, DB'de
//      name_key, göç 090). Ayarlar'da 422 name 'taken'; düzenleyicide var olan etiket seçilir.
//   2. Silme yok; pasife alınan etiket editörde seçilemez, eski sorularda kalır.
//   3. Ad değişince yayınlanmış soruların boyutu değişmez (yayındaki soru kilitli; geçmiş
//      raporlar o günkü adla kalır). Sayaç güncel ada göre sayar.
import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../../../audit/audit.service.js';
import { ApiError } from '../../../common/http/api-error.js';
import { basHarfBuyuk, fold } from '../../../common/text/text.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import type { ReportTagCreateDto, ReportTagUpdateDto } from '../dto/report-tag.dto.js';
import { ReportTagsRepository, type ReportTagRow } from '../repositories/report-tags.repository.js';

const EN_UZUN_AD = 30;

const tagErrors = {
  notFound: () => new ApiError(HttpStatus.NOT_FOUND, 'NOT_FOUND'),
  validation: (fields: Record<string, string>) =>
    new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', fields),
};

/** Sözleşmedeki ReportTag. */
export interface ReportTag {
  id: string;
  name: string;
  active: boolean;
  questionCount: number;
}

/** Postgres benzersizlik ihlali: aynı adı iki istek aynı anda açmaya çalıştı. */
const tekillikIhlali = (e: unknown): boolean =>
  typeof e === 'object' && e !== null && (e as { code?: string }).code === '23505';

@Injectable()
export class ReportTagsService {
  constructor(
    private readonly repo: ReportTagsRepository,
    private readonly audit: AuditService,
  ) {}

  async list(user: SessionUser): Promise<ReportTag[]> {
    return (await this.repo.list(user.tenantId)).map(etiket);
  }

  async create(user: SessionUser, dto: ReportTagCreateDto, ip: string | null): Promise<ReportTag> {
    const name = await this.ad(user.tenantId, dto.name);
    try {
      const id = await this.repo.transaction(async (trx) => {
        const yeni = await this.repo.insert(trx, user.tenantId, name, user.userId);
        await this.audit.append(trx, {
          tenantId: user.tenantId,
          actorId: user.userId,
          action: 'reportTag.create',
          subjectType: 'reportTag',
          subjectId: yeni,
          meta: { name },
          ip,
        });
        return yeni;
      });
      return { id, name, active: true, questionCount: 0 };
    } catch (e) {
      if (tekillikIhlali(e)) throw tagErrors.validation({ name: 'taken' });
      throw e;
    }
  }

  /**
   * Düzenleyici: adı aynı sayılan etiket varsa onu döner (existed), yoksa oluşturur. Pasif etiket
   * seçilemez (422 name 'inactive'; Ayarlar'dan açılır). Aynı anda iki istek gelirse ikincisi ilkini bulur.
   */
  async ensure(user: SessionUser, ham: string, ip: string | null): Promise<{ name: string; existed: boolean }> {
    const bul = async () => {
      const k = fold(ham);
      return (await this.repo.list(user.tenantId)).find((t) => fold(t.name) === k);
    };
    const mevcut = await bul();
    if (mevcut) {
      if (!mevcut.active) throw tagErrors.validation({ name: 'inactive' });
      return { name: mevcut.name, existed: true };
    }
    try {
      return { name: (await this.create(user, { name: ham }, ip)).name, existed: false };
    } catch (e) {
      // Arada başka biri aynı etiketi açtıysa ('taken') onu seç
      const yarisan = e instanceof ApiError ? await bul() : undefined;
      if (yarisan?.active) return { name: yarisan.name, existed: true };
      throw e;
    }
  }

  async update(user: SessionUser, id: string, dto: ReportTagUpdateDto, ip: string | null): Promise<ReportTag> {
    const mevcut = await this.bul(user.tenantId, id);
    const name = await this.ad(user.tenantId, dto.name, id);
    try {
      await this.repo.transaction(async (trx) => {
        await this.repo.update(trx, id, { name, active: dto.active });
        await this.audit.append(trx, {
          tenantId: user.tenantId,
          actorId: user.userId,
          action: 'reportTag.update',
          subjectType: 'reportTag',
          subjectId: id,
          meta: { from: mevcut.name, name, active: dto.active },
          ip,
        });
      });
    } catch (e) {
      if (tekillikIhlali(e)) throw tagErrors.validation({ name: 'taken' });
      throw e;
    }
    return etiket((await this.bul(user.tenantId, id)));
  }

  /* ---------- yardımcılar ---------- */

  private async bul(tenantId: string, id: string): Promise<ReportTagRow> {
    if (!/^\d+$/.test(id)) throw tagErrors.notFound();
    const r = (await this.repo.list(tenantId, id))[0];
    if (!r) throw tagErrors.notFound();
    return r;
  }

  /** Temizlenmiş ad (ilk harf büyük); boş/uzunsa 'required', başka etiketle aynı sayılırsa 'taken'. */
  private async ad(tenantId: string, ham: string, haric?: string): Promise<string> {
    const name = basHarfBuyuk(ham);
    if (!name || name.length > EN_UZUN_AD) throw tagErrors.validation({ name: 'required' });
    const n = fold(name);
    if ((await this.repo.list(tenantId)).some((t) => t.id !== haric && fold(t.name) === n)) {
      throw tagErrors.validation({ name: 'taken' });
    }
    return name;
  }
}

const etiket = (r: ReportTagRow): ReportTag => ({
  id: r.id,
  name: r.name,
  active: r.active,
  questionCount: r.question_count,
});
