// Kişi rollerinin iş kuralları.
//
// Yetki: OKUMA her oturuma açık — rol listesi kişi kartı, gruplar, yönetici kapsamı ve
// gönderim hedef kitlesi ekranlarının hepsinde lazım; gizlemek bir şey korumaz.
// YAZMA yalnız süper adminde, Ayarlar'ın diğer sekmeleri gibi (tasarım 7.9). Yeni bir
// izin kodu açılmadı: kod açmak sözleşmeyi (panel Permission tipi + çeviriler) de
// değiştirmeyi gerektirir, kataloğu bir sekme için büyütmeye değmez.
//
// Dört kural:
//   1. Kod oluşturulduktan sonra DEĞİŞMEZ. Davet ve cevap anlık görüntüleri kodu metin
//      olarak saklıyor; kodu değiştirmek geçmiş raporların kırılımını bozardı.
//   2. Rol SİLİNMEZ, pasife alınır. Silmek aynı sebeple geçmişi dilsizleştirir.
//   3. Sistem rolü (çalışan/müşteri/paydaş) pasife alınamaz; adı ve sırası değişebilir.
//      Kurum "Paydaş" yerine "Bayi çalışanı" diyebilsin diye ad serbest, kod sabit.
//   4. Pasife alınan rol kişilerden DÜŞMEZ: taşıyanlar taşımaya devam eder, yalnız yeni
//      atama yapılamaz. Düşürmek, bir kişiyi rolsüz bırakabilirdi.
import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../../audit/audit.service.js';
import { ApiError } from '../../common/api-error.js';
import { squash } from '../../common/text.js';
import type { SessionUser } from '../auth/auth.repository.js';
import type { PersonRoleCreateDto, PersonRoleUpdateDto } from './dto/person-role.dto.js';
import { PersonRolesRepository, type RoleRow } from './person-roles.repository.js';
import type { PersonRole } from './person-roles.types.js';

const roleErrors = {
  forbidden: () => new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN'),
  notFound: () => new ApiError(HttpStatus.NOT_FOUND, 'ROLE_NOT_FOUND'),
  codeTaken: () => new ApiError(HttpStatus.CONFLICT, 'ROLE_CODE_TAKEN'),
  /** Sistem rolü pasife alınamaz. */
  isSystem: () => new ApiError(HttpStatus.CONFLICT, 'ROLE_SYSTEM'),
  /** Kurumda en az bir aktif rol kalmalı. */
  lastActive: () => new ApiError(HttpStatus.CONFLICT, 'ROLE_LAST_ACTIVE'),
  validation: (fields: Record<string, string>) =>
    new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', fields),
};

@Injectable()
export class PersonRolesService {
  constructor(
    private readonly repo: PersonRolesRepository,
    private readonly audit: AuditService,
  ) {}

  async list(user: SessionUser): Promise<PersonRole[]> {
    const rows = await this.repo.list(user.tenantId);
    return rows.map((r) => this.rol(r));
  }

  async create(
    user: SessionUser,
    dto: PersonRoleCreateDto,
    ip: string | null,
  ): Promise<PersonRole> {
    this.yetki(user);
    const name = squash(dto.name);
    if (!name) throw roleErrors.validation({ name: 'required' });
    if (await this.repo.codeTaken(user.tenantId, dto.code)) throw roleErrors.codeTaken();

    const id = await this.repo.transaction(async (trx) => {
      const yeni = await this.repo.insert(trx, user.tenantId, {
        code: dto.code,
        name,
        sort: dto.sort,
      });
      await this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'personRole.create',
        subjectType: 'personRole',
        subjectId: yeni,
        meta: { code: dto.code, name },
        ip,
      });
      return yeni;
    });

    return this.getir(user.tenantId, id);
  }

  async update(
    user: SessionUser,
    id: string,
    dto: PersonRoleUpdateDto,
    ip: string | null,
  ): Promise<PersonRole> {
    this.yetki(user);
    const name = squash(dto.name);
    if (!name) throw roleErrors.validation({ name: 'required' });
    const mevcut = await this.bul(user.tenantId, id);

    await this.repo.transaction(async (trx) => {
      await this.repo.update(trx, id, { name, sort: dto.sort });
      await this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'personRole.update',
        subjectType: 'personRole',
        subjectId: id,
        meta: { code: mevcut.code, from: mevcut.name, to: name },
        ip,
      });
    });

    return this.getir(user.tenantId, id);
  }

  async deactivate(user: SessionUser, id: string, ip: string | null): Promise<void> {
    this.yetki(user);
    const rol = await this.bul(user.tenantId, id);
    if (rol.is_system) throw roleErrors.isSystem();
    if (rol.status === 'active' && (await this.repo.activeCount(user.tenantId)) <= 1) {
      throw roleErrors.lastActive();
    }

    await this.durumYaz(user, rol, 'passive', 'personRole.deactivate', ip);
  }

  async reactivate(user: SessionUser, id: string, ip: string | null): Promise<void> {
    this.yetki(user);
    const rol = await this.bul(user.tenantId, id);
    await this.durumYaz(user, rol, 'active', 'personRole.reactivate', ip);
  }

  private async durumYaz(
    user: SessionUser,
    rol: RoleRow,
    status: 'active' | 'passive',
    action: 'personRole.deactivate' | 'personRole.reactivate',
    ip: string | null,
  ): Promise<void> {
    if (rol.status === status) return; // zaten o durumda: sessiz geç, günlüğü şişirme

    await this.repo.transaction(async (trx) => {
      await this.repo.setStatus(trx, rol.id, status);
      await this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action,
        subjectType: 'personRole',
        subjectId: rol.id,
        meta: { code: rol.code, name: rol.name, personCount: String(rol.person_count) },
        ip,
      });
    });
  }

  private async bul(tenantId: string, id: string): Promise<RoleRow> {
    const rol = await this.repo.byId(tenantId, id);
    if (!rol) throw roleErrors.notFound();
    return rol;
  }

  private async getir(tenantId: string, id: string): Promise<PersonRole> {
    return this.rol(await this.bul(tenantId, id));
  }

  private rol(r: RoleRow): PersonRole {
    return {
      id: r.id,
      code: r.code,
      name: r.name,
      isSystem: r.is_system,
      sort: r.sort,
      status: r.status,
      personCount: r.person_count,
    };
  }

  private yetki(user: SessionUser): void {
    if (!user.isSuperAdmin) throw roleErrors.forbidden();
  }
}
