// Kişi modülündeki üç servisin (PeopleService, PeopleBulkService, PhoneRevealService) ortak
// parçaları: hata kodları, birim kontrolü, tekillik çevirisi, denetim kaydı.
// 18 Kasım 2026'da people.service.ts (1.001 satır) bölünürken buraya alındı; davranış aynı.
import { HttpStatus } from '@nestjs/common';
import type { Kysely } from 'kysely';
import type { AuditService } from '../../../audit/audit.service.js';
import type { AuditAction } from '../../../audit/audit-actions.js';
import { ApiError } from '../../../common/http/api-error.js';
import type { DB } from '../../../db/types.generated.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import type { Scope } from '../../auth/lib/scope.js';
import type { UnitsRepository } from '../../units/repositories/units.repository.js';

export const peopleErrors = {
  /** Yok ya da kapsam dışı. */
  notFound: () => new ApiError(HttpStatus.NOT_FOUND, 'PERSON_NOT_FOUND'),
  /** Alan bazlı doğrulama (ekran ilgili alanı kırmızıya boyar). */
  validation: (fields: Record<string, string>) =>
    new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', fields),
  /** Birim yok, pasif ya da yöneticinin kapsamı dışında. */
  unitOutOfScope: () =>
    new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'UNIT_OUT_OF_SCOPE'),
  /** Numara ya da sicil/cari kod başka kayıtta. */
  conflict: () => new ApiError(HttpStatus.CONFLICT, 'PERSON_CONFLICT'),
  /** Aynı birimde aynı adlı kişi var, gerekçe yazılmamış. */
  similar: () => new ApiError(HttpStatus.CONFLICT, 'PERSON_SIMILAR'),
  /** Kimlik değişikliği engeli; `identity` hangi kural olduğunu söyler. */
  identity: (kind: string) =>
    new ApiError(HttpStatus.CONFLICT, 'PERSON_IDENTITY', { identity: kind }),
  /** Kaydı başkası değiştirmiş: ekran yeniden yükleyip farkı gösterir. */
  version: () => new ApiError(HttpStatus.CONFLICT, 'PERSON_VERSION'),
  /** Entegrasyondan gelen kayıt panelden pasife alınamaz. */
  lockedSource: () => new ApiError(HttpStatus.CONFLICT, 'PERSON_LOCKED_SOURCE'),
  /** Birimi pasif olan kişi aktifleştirilemez; önce birim açılır. */
  unitPassive: () => new ApiError(HttpStatus.CONFLICT, 'PERSON_UNIT_PASSIVE'),
  /**
   * Uç izni (people.manage) var ama eylemin kendi izni yok.
   * PermissionGuard'ın 403'üyle aynı zarf: ekran aynı mesajı basar.
   */
  actionForbidden: (permission: string) =>
    new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN', { permission }),
};

/** Hedef birim: var olmalı, AKTİF olmalı ve yöneticinin kapsamında olmalı. */
export async function aktifBirim(
  units: UnitsRepository,
  tenantId: string,
  unitId: string,
  scope: Scope,
): Promise<{ id: string; name: string }> {
  const birim = await units.findById(tenantId, unitId, scope);
  // Pasif birime kişi bağlanamaz: birim pasife alınırken "aktif kişisi yok" diye
  // kontrol ediliyor, sonradan kişi eklenmesi o kuralı arkadan dolanmak olurdu.
  if (!birim || birim.status !== 'active') throw peopleErrors.unitOutOfScope();
  return { id: birim.id, name: birim.name };
}

/**
 * Kontrol ile yazma arasına başka bir istek girip aynı numarayı/kodu alabilir.
 * Son söz veritabanındaki tekillik kısıtlarında: o hatayı 500 yerine 409 yapar.
 */
export async function kisiCakismasiniCevir<T>(is: () => Promise<T>): Promise<T> {
  try {
    return await is();
  } catch (err) {
    const pg = err as { code?: string; constraint?: string };
    if (pg?.code === '23505' && (pg.constraint === 'persons_phone_uq' || pg.constraint === 'persons_extref_uq')) {
      throw peopleErrors.conflict();
    }
    throw err;
  }
}

/** Kişi denetim kaydı. Transaction içinde çağrılır (hash zinciri kilidi oradadır). */
export async function kisiDenetimi(
  audit: AuditService,
  trx: Kysely<DB>,
  user: SessionUser,
  action: AuditAction,
  /** Toplu işlemde tek bir özne yok: null geçilir. */
  subjectId: string | null,
  meta: Record<string, unknown> | null,
  ip: string | null,
): Promise<void> {
  await audit.append(trx, {
    tenantId: user.tenantId,
    actorId: user.userId,
    action,
    subjectType: 'person',
    subjectId,
    meta,
    ip,
  });
}
