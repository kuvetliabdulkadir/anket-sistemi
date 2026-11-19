// Anket devri (Faz 2 kapanışı, 19 Kasım; Faz 1'de "Faz 2'ye bırakıldı" denmişti).
// Sözleşme: frontend/packages/api/src/managers.ts (transfer, transferTargets, deactivate transferTo).
//
// Kurallar (sahte API ile aynı):
//   1. Yalnız süper yönetici (controller'da @RequireSuperAdmin).
//   2. Devralan: aktif (parolasını kurmuş) başka bir yönetici ve anket oluşturma izni (survey.create)
//      olmalı. Değilse 404: listede olmayan biri seçilemez.
//   3. Adayın kapsamı devredenden darsa listede işaretlenir (narrower): seçilebilir, ama bazı
//      anketlerin kitlesini artık göremeyebilir. Karar süper yöneticinin.
//   4. Devredilen: silinmemiş anketlerin hepsi. Devir işlem günlüğüne yazılır; yönetici
//      detayındaki "devir geçmişi" de oradan okunur.
//   5. Anketi olan yönetici devretmeden pasife alınamaz: 409 HAS_SURVEYS (ManagersService.deactivate).
import { HttpStatus, Injectable } from '@nestjs/common';
import type { Kysely } from 'kysely';
import { AuditService } from '../../../audit/audit.service.js';
import { ApiError } from '../../../common/http/api-error.js';
import type { DB } from '../../../db/types.generated.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { PermissionsService } from '../../auth/services/permissions.service.js';
import { ManagerTransferRepository, type ScopeRow } from '../repositories/manager-transfer.repository.js';

export interface TransferTarget {
  id: string;
  name: string;
  /** Kapsamı devredeninkinden dar (bazı birimleri görmüyor). */
  narrower: boolean;
}

export interface TransferItem {
  at: string;
  from: string;
  to: string;
  count: number;
}

const transferErrors = {
  notFound: () => new ApiError(HttpStatus.NOT_FOUND, 'MANAGER_NOT_FOUND'),
  hasSurveys: (count: number) => new ApiError(HttpStatus.CONFLICT, 'HAS_SURVEYS', { count: String(count) }),
};

/** Kapsam: null = tüm kurum; değilse yol + altları da mı. */
type Kapsam = { path: string; inc: boolean }[] | null;

@Injectable()
export class ManagerTransferService {
  constructor(
    private readonly repo: ManagerTransferRepository,
    private readonly perms: PermissionsService,
    private readonly audit: AuditService,
  ) {}

  counts(tenantId: string, userId: string): Promise<{ total: number; active: number }> {
    return this.repo.counts(tenantId, userId);
  }

  async history(tenantId: string, userId: string): Promise<TransferItem[]> {
    return (await this.repo.history(tenantId, userId)).map((r) => ({ ...r, at: r.at.toISOString() }));
  }

  /** Devralabilecek yöneticiler (kural 2–3). `from` görünür bir yönetici olmalı (çağıran denetler). */
  async targets(user: SessionUser, from: { id: string; is_admin: boolean }): Promise<TransferTarget[]> {
    const adaylar = await this.repo.candidates(user.tenantId, from.id);
    const izinli = [];
    for (const a of adaylar) {
      const yetki = await this.perms.forUser(a.id, a.is_admin);
      if (yetki.permissions.includes('survey.create')) izinli.push(a);
    }
    const satirlar = await this.repo.scopes([from.id, ...izinli.map((a) => a.id)]);
    const benim = kapsamOf(from.id, from.is_admin, satirlar);
    return izinli.map((a) => ({
      id: a.id,
      name: a.name,
      narrower: dahaDar(benim, kapsamOf(a.id, a.is_admin, satirlar)),
    }));
  }

  /** Devralan geçerli mi (kural 2); değilse null. */
  async gecerliHedef(
    user: SessionUser,
    from: { id: string; is_admin: boolean },
    toId: string | undefined,
  ): Promise<{ id: string; name: string } | null> {
    if (!toId) return null;
    return (await this.targets(user, from)).find((x) => x.id === toId) ?? null;
  }

  /** Yönetici detayındaki "Anketlerini devret". Devredilen anket sayısını döner. */
  async transfer(
    user: SessionUser,
    from: { id: string; name: string; is_admin: boolean },
    toId: string,
    ip: string | null,
  ): Promise<{ count: number }> {
    const to = await this.gecerliHedef(user, from, toId);
    if (!to) throw transferErrors.notFound();
    const count = await this.repo.transaction((trx) => this.tasi(trx, user, from, to, ip));
    return { count };
  }

  /** Pasife alma için: anketi varsa geçerli devralan şart (kural 5). Devralanı döner. */
  async pasifOncesi(
    user: SessionUser,
    from: { id: string; is_admin: boolean },
    toId: string | undefined,
  ): Promise<{ id: string; name: string } | null> {
    const { total } = await this.repo.counts(user.tenantId, from.id);
    if (total === 0) return null;
    const to = await this.gecerliHedef(user, from, toId);
    if (!to) throw transferErrors.hasSurveys(total);
    return to;
  }

  /** Taşı + günlüğe yaz (açık bir işlemin içinde). */
  async tasi(
    trx: Kysely<DB>,
    user: SessionUser,
    from: { id: string; name: string },
    to: { id: string; name: string },
    ip: string | null,
  ): Promise<number> {
    const count = await this.repo.move(trx, user.tenantId, from.id, to.id);
    await this.audit.append(trx, {
      tenantId: user.tenantId,
      actorId: user.userId,
      action: 'manager.surveysTransfer',
      subjectType: 'user',
      subjectId: from.id,
      meta: { fromId: from.id, toId: to.id, from: from.name, to: to.name, count },
      ip,
    });
    return count;
  }
}

function kapsamOf(userId: string, isAdmin: boolean, satirlar: ScopeRow[]): Kapsam {
  if (isAdmin) return null;
  const benim = satirlar.filter((s) => s.user_id === userId);
  if (benim.some((s) => s.unit_path === null)) return null;
  return benim.map((s) => ({ path: s.unit_path!, inc: s.include_descendants }));
}

/** `aday`, `benim`in gördüğü bir birimi görmüyorsa true. */
function dahaDar(benim: Kapsam, aday: Kapsam): boolean {
  if (aday === null) return false;
  if (benim === null) return true;
  const kapsar = (p: { path: string; inc: boolean }) =>
    aday.some((q) => (q.path === p.path && (q.inc || !p.inc)) || (q.inc && p.path.startsWith(`${q.path}.`)));
  return benim.some((p) => !kapsar(p));
}
