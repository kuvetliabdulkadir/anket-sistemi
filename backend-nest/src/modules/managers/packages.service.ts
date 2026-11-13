// Rol paketlerinin iş kuralları. Sözleşme: frontend/packages/api/src/managers.ts
//
// Yetki: Yöneticiler ekranı yalnız SÜPER ADMİNDE (tasarım 7.8). İzin kataloğunda
// "yöneticileri yönet" diye bir kod yok; davet uçlarındaki kuralın aynısı uygulanıyor.
//
// Üç kural:
//   1. Hazır paket (is_system) düzenlenemez — yalnız kopyalanıp kopyası değiştirilir.
//   2. Paketteki izin kataloğda olmalı; uydurma kod sessizce yazılmaz.
//   3. Paket değişikliği onu kullanan HERKESE yansır; bu yüzden değişiklik denetime yazılır.
import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../../audit/audit.service.js';
import { ApiError } from '../../common/api-error.js';
import { PERMISSION_CODES } from '../../common/permissions.js';
import { squash } from '../../common/text.js';
import type { SessionUser } from '../auth/auth.repository.js';
import type { PackageDto } from './dto/package.dto.js';
import type { RolePackage } from './managers.types.js';
import { PackagesRepository, type PackageRow } from './packages.repository.js';

const packageErrors = {
  forbidden: () => new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN'),
  notFound: () => new ApiError(HttpStatus.NOT_FOUND, 'PACKAGE_NOT_FOUND'),
  /** Hazır paket düzenlenemez. */
  builtIn: () => new ApiError(HttpStatus.CONFLICT, 'PACKAGE_BUILT_IN'),
  /** Aynı adda paket var. */
  duplicateName: () => new ApiError(HttpStatus.CONFLICT, 'PACKAGE_NAME_TAKEN'),
  validation: (fields: Record<string, string>) =>
    new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', fields),
};

@Injectable()
export class PackagesService {
  constructor(
    private readonly repo: PackagesRepository,
    private readonly audit: AuditService,
  ) {}

  async list(user: SessionUser): Promise<RolePackage[]> {
    this.yetki(user);
    const rows = await this.repo.list(user.tenantId);
    return rows.map((r) => this.paket(r));
  }

  async create(user: SessionUser, dto: PackageDto, ip: string | null): Promise<RolePackage> {
    this.yetki(user);
    const veri = this.dogrula(dto);

    const id = await this.cakismayiCevir(() =>
      this.repo.transaction(async (trx) => {
        const yeni = await this.repo.insert(trx, user.tenantId, veri);
        await this.repo.setPermissions(trx, yeni, veri.permissions);
        await this.audit.append(trx, {
          tenantId: user.tenantId,
          actorId: user.userId,
          action: 'rolePackage.create',
          subjectType: 'role',
          subjectId: yeni,
          meta: { name: veri.name, permissions: veri.permissions.length },
          ip,
        });
        return yeni;
      }),
    );

    return (await this.byId(user, id))!;
  }

  /** Paket değişikliği onu kullanan herkese yansır; hazır pakete dokunulmaz. */
  async update(
    user: SessionUser,
    id: string,
    dto: PackageDto,
    ip: string | null,
  ): Promise<RolePackage> {
    this.yetki(user);
    const mevcut = await this.repo.byId(user.tenantId, id);
    if (!mevcut) throw packageErrors.notFound();
    if (mevcut.is_system) throw packageErrors.builtIn();

    const veri = this.dogrula(dto);

    await this.cakismayiCevir(() =>
      this.repo.transaction(async (trx) => {
        await this.repo.rename(trx, id, veri);
        await this.repo.setPermissions(trx, id, veri.permissions);
        await this.audit.append(trx, {
          tenantId: user.tenantId,
          actorId: user.userId,
          action: 'rolePackage.update',
          subjectType: 'role',
          subjectId: id,
          meta: {
            name: veri.name,
            permissions: veri.permissions.length,
            // Kaç kişinin yetkisi değişti: denetimde en çok bu soruluyor.
            affected: mevcut.user_count,
          },
          ip,
        });
      }),
    );

    return (await this.byId(user, id))!;
  }

  /** Hazır paketi değiştirmenin tek yolu: kopyala, kopyayı düzenle. */
  async duplicate(user: SessionUser, id: string, ip: string | null): Promise<RolePackage> {
    this.yetki(user);
    const kaynak = await this.repo.byId(user.tenantId, id);
    if (!kaynak) throw packageErrors.notFound();

    const ad = await this.repo.freeName(user.tenantId, kaynak.name);

    const yeniId = await this.cakismayiCevir(() =>
      this.repo.transaction(async (trx) => {
        const yeni = await this.repo.insert(trx, user.tenantId, {
          name: ad,
          description: kaynak.description,
        });
        await this.repo.setPermissions(trx, yeni, kaynak.permissions ?? []);
        await this.audit.append(trx, {
          tenantId: user.tenantId,
          actorId: user.userId,
          action: 'rolePackage.duplicate',
          subjectType: 'role',
          subjectId: yeni,
          meta: { from: id, name: ad },
          ip,
        });
        return yeni;
      }),
    );

    return (await this.byId(user, yeniId))!;
  }

  private async byId(user: SessionUser, id: string): Promise<RolePackage | null> {
    const row = await this.repo.byId(user.tenantId, id);
    return row ? this.paket(row) : null;
  }

  private paket(r: PackageRow): RolePackage {
    return {
      id: r.id,
      name: r.name,
      description: r.description,
      builtIn: r.is_system,
      permissions: r.permissions ?? [],
      userCount: r.user_count,
    };
  }

  /** Ad boş olamaz; izinler kataloğda olmalı (uydurma kod sessizce yazılmaz). */
  private dogrula(dto: PackageDto): { name: string; description: string; permissions: string[] } {
    const name = squash(dto.name);
    if (!name) throw packageErrors.validation({ name: 'required' });

    const tanimsiz = dto.permissions.filter((k) => !PERMISSION_CODES.includes(k));
    if (tanimsiz.length > 0) {
      throw packageErrors.validation({ permissions: 'invalid' });
    }

    return {
      name,
      description: squash(dto.description),
      // Tekrar eden kod gelirse sessizce teke iner.
      permissions: [...new Set(dto.permissions)],
    };
  }

  /** Şemadaki UNIQUE (tenant_id, name) ihlalini 409'a çevirir. */
  private async cakismayiCevir<T>(is: () => Promise<T>): Promise<T> {
    try {
      return await is();
    } catch (err) {
      const pg = err as { code?: string };
      if (pg?.code === '23505') throw packageErrors.duplicateName();
      throw err;
    }
  }

  private yetki(user: SessionUser): void {
    if (!user.isSuperAdmin) throw packageErrors.forbidden();
  }
}
