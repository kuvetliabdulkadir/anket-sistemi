// Anket kategorilerinin iş kuralları. Sözleşme: frontend/packages/api/src/surveys.ts
// (categoriesApi) ve settings.ts (categoryAdminApi).
//
// Yetki:
//   - Liste: oturumu olan herkes (anket ekranındaki seçici).
//   - Yeni kategori: survey.create (anket oluşturan, seçicide yeni kategori açabilir).
//   - Ayarlar ekranı (düzenle, birleştir, aktif/pasif): yalnız süper yönetici.
//
// Kurallar:
//   1. Ad 1–40 karakter; AKTİF kategoriler arasında büyük/küçük harf duyarsız tekil.
//      Pasif kategorinin adı yeniden kullanılabilir.
//   2. Renk onaltılık kod (#rrggbb).
//   3. Hazır kategori (sistem şablonunun kullandığı) pasife alınamaz, birleştirilemez.
//   4. Birleştirme: anketler ve kurum şablonları hedefe taşınır, kaynak pasife alınır.
import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../../audit/audit.service.js';
import { ApiError } from '../../common/api-error.js';
import { squash, trLower } from '../../common/text.js';
import type { SessionUser } from '../auth/auth.repository.js';
import { PermissionsService } from '../auth/permissions.service.js';
import { CategoriesRepository, type CategoryAdminRow, type CategoryRow } from './categories.repository.js';
import type { CategoryDto } from './dto/category.dto.js';

const CREATE = 'survey.create';
const EN_UZUN_AD = 40;
const RENK = /^#[0-9a-fA-F]{6}$/;

const categoryErrors = {
  forbidden: (permission?: string) =>
    new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN', permission ? { permission } : undefined),
  notFound: () => new ApiError(HttpStatus.NOT_FOUND, 'NOT_FOUND'),
  validation: (fields: Record<string, string>) =>
    new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', fields),
  exists: (existingId?: string) =>
    new ApiError(HttpStatus.CONFLICT, 'CATEGORY_EXISTS', existingId ? { existingId } : undefined),
  builtIn: () => new ApiError(HttpStatus.CONFLICT, 'CATEGORY_BUILTIN'),
};

/** Sözleşmedeki Category. */
export interface Category {
  id: string;
  name: string;
  color: string;
  active: boolean;
}

/** Sözleşmedeki CategoryAdmin. */
export interface CategoryAdmin extends Category {
  builtIn: boolean;
  surveyCount: number;
  templateCount: number;
  createdBy: string;
}

/** Postgres benzersizlik ihlali: aynı adı iki istek aynı anda açmaya çalıştı. */
const tekillikIhlali = (e: unknown): boolean =>
  typeof e === 'object' && e !== null && (e as { code?: string }).code === '23505';

@Injectable()
export class CategoriesService {
  constructor(
    private readonly repo: CategoriesRepository,
    private readonly perms: PermissionsService,
    private readonly audit: AuditService,
  ) {}

  async list(user: SessionUser): Promise<Category[]> {
    return (await this.repo.list(user.tenantId)).map(kategori);
  }

  async create(user: SessionUser, dto: CategoryDto, ip: string | null): Promise<Category> {
    if (!user.isSuperAdmin) {
      const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
      if (!yetki.permissions.includes(CREATE)) throw categoryErrors.forbidden(CREATE);
    }
    const name = squash(dto.name);
    if (!name || name.length > EN_UZUN_AD) throw categoryErrors.validation({ name: 'invalid' });
    if (!RENK.test(dto.color)) throw categoryErrors.validation({ color: 'invalid' });

    const ayni = await this.ayniAdli(user.tenantId, name);
    if (ayni) throw categoryErrors.exists(ayni.id);

    try {
      const id = await this.repo.transaction(async (trx) => {
        const yeni = await this.repo.insert(trx, user.tenantId, { name, color: dto.color, userId: user.userId });
        await this.audit.append(trx, {
          tenantId: user.tenantId,
          actorId: user.userId,
          action: 'surveyCategory.create',
          subjectType: 'surveyCategory',
          subjectId: yeni,
          meta: { name },
          ip,
        });
        return yeni;
      });
      return { id, name, color: dto.color, active: true };
    } catch (e) {
      if (tekillikIhlali(e)) throw categoryErrors.exists();
      throw e;
    }
  }

  /* ---------- Ayarlar → Anket kategorileri (süper yönetici) ---------- */

  async adminList(user: SessionUser): Promise<CategoryAdmin[]> {
    this.yonetici(user);
    return (await this.repo.adminList(user.tenantId)).map(yonetimSatiri);
  }

  async update(user: SessionUser, id: string, dto: CategoryDto, ip: string | null): Promise<CategoryAdmin> {
    this.yonetici(user);
    const mevcut = await this.bul(user.tenantId, id);
    const name = squash(dto.name);
    if (!name || name.length > EN_UZUN_AD) throw categoryErrors.validation({ name: 'required' });
    if (!RENK.test(dto.color)) throw categoryErrors.validation({ color: 'invalid' });
    const ayni = await this.ayniAdli(user.tenantId, name, id);
    if (ayni) throw categoryErrors.validation({ name: 'taken' });

    try {
      await this.repo.transaction(async (trx) => {
        await this.repo.update(trx, id, { name, color: dto.color });
        await this.audit.append(trx, {
          tenantId: user.tenantId,
          actorId: user.userId,
          action: 'surveyCategory.update',
          subjectType: 'surveyCategory',
          subjectId: id,
          meta: { from: mevcut.name, name, colorChanged: mevcut.color !== dto.color },
          ip,
        });
      });
    } catch (e) {
      if (tekillikIhlali(e)) throw categoryErrors.validation({ name: 'taken' });
      throw e;
    }
    return (await this.yonetimTek(user.tenantId, id))!;
  }

  async merge(user: SessionUser, id: string, targetId: string, ip: string | null): Promise<{ moved: number }> {
    this.yonetici(user);
    const kaynak = await this.repo.byId(user.tenantId, id);
    const hedef = await this.repo.byId(user.tenantId, targetId);
    if (!kaynak || !hedef || kaynak.id === hedef.id || !hedef.active) {
      throw categoryErrors.validation({ targetId: 'required' });
    }
    if ((await this.yonetimTek(user.tenantId, id))?.builtIn) throw categoryErrors.builtIn();

    return this.repo.transaction(async (trx) => {
      const moved = await this.repo.moveAll(trx, user.tenantId, kaynak.id, hedef.id);
      await this.repo.setActive(trx, kaynak.id, false);
      await this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'surveyCategory.merge',
        subjectType: 'surveyCategory',
        subjectId: kaynak.id,
        meta: { from: kaynak.name, to: hedef.name, moved },
        ip,
      });
      return { moved };
    });
  }

  async setActive(user: SessionUser, id: string, active: boolean, ip: string | null): Promise<void> {
    this.yonetici(user);
    const mevcut = await this.bul(user.tenantId, id);
    if (mevcut.active === active) return;
    if (!active && (await this.yonetimTek(user.tenantId, id))?.builtIn) throw categoryErrors.builtIn();
    if (active && (await this.ayniAdli(user.tenantId, mevcut.name, id))) throw categoryErrors.exists();

    try {
      await this.repo.transaction(async (trx) => {
        await this.repo.setActive(trx, id, active);
        await this.audit.append(trx, {
          tenantId: user.tenantId,
          actorId: user.userId,
          action: active ? 'surveyCategory.activate' : 'surveyCategory.deactivate',
          subjectType: 'surveyCategory',
          subjectId: id,
          meta: { name: mevcut.name },
          ip,
        });
      });
    } catch (e) {
      if (tekillikIhlali(e)) throw categoryErrors.exists();
      throw e;
    }
  }

  /* ---------- yardımcılar ---------- */

  private yonetici(user: SessionUser): void {
    if (!user.isSuperAdmin) throw categoryErrors.forbidden();
  }

  private async bul(tenantId: string, id: string): Promise<CategoryRow> {
    const r = await this.repo.byId(tenantId, id);
    if (!r) throw categoryErrors.notFound();
    return r;
  }

  private async yonetimTek(tenantId: string, id: string): Promise<CategoryAdmin | null> {
    const r = (await this.repo.adminList(tenantId, id))[0];
    return r ? yonetimSatiri(r) : null;
  }

  /** Aynı adlı AKTİF kategori (Türkçe küçük harfle karşılaştırılır). */
  private async ayniAdli(tenantId: string, name: string, haric?: string): Promise<CategoryRow | null> {
    const n = trLower(name);
    const liste = await this.repo.list(tenantId);
    return liste.find((c) => c.active && c.id !== haric && trLower(c.name) === n) ?? null;
  }
}

const kategori = (r: CategoryRow): Category => ({ id: r.id, name: r.name, color: r.color, active: r.active });

const yonetimSatiri = (r: CategoryAdminRow): CategoryAdmin => ({
  ...kategori(r),
  builtIn: r.built_in,
  surveyCount: r.survey_count,
  templateCount: r.template_count,
  createdBy: r.created_by_name ?? '—',
});
