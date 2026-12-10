// Rapor erişimi kuralları (göç 075). Anketin sahibi ve süper yönetici görür ve değiştirir; başkasına anket
// "yok" (404) görünür, liste sızmaz. Değişiklik ve denetim satırı tek işlemde yazılır.
import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../../../audit/audit.service.js';
import { ApiError } from '../../../common/http/api-error.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import type { ReportAccessDto } from '../dto/report-access.dto.js';
import { ReportAccessRepository, type Izleyici } from '../repositories/report-access.repository.js';

const ID = /^\d{1,18}$/;
const ARAMA_SINIRI = 50;

const hata = {
  notFound: () => new ApiError(HttpStatus.NOT_FOUND, 'SURVEY_NOT_FOUND'),
  invalidViewers: () =>
    new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', { viewerIds: 'invalid' }),
};

export interface ReportAccessView {
  mode: 'standard' | 'restricted';
  viewers: Izleyici[];
}

@Injectable()
export class ReportAccessService {
  constructor(
    private readonly repo: ReportAccessRepository,
    private readonly audit: AuditService,
  ) {}

  async get(user: SessionUser, id: string): Promise<ReportAccessView> {
    const a = await this.sahibin(user, id);
    return { mode: a.mode, viewers: await this.repo.izleyiciler(id) };
  }

  async candidates(user: SessionUser, id: string, q: string | undefined): Promise<{ items: Izleyici[] }> {
    const a = await this.sahibin(user, id);
    return { items: await this.repo.adaylar(user.tenantId, a.ownerId, { q, limit: ARAMA_SINIRI }) };
  }

  async put(user: SessionUser, id: string, dto: ReportAccessDto, ip: string | null): Promise<ReportAccessView> {
    if (!ID.test(id)) throw hata.notFound();
    await this.repo.transaction(async (trx) => {
      const a = await this.repo.anket(user.tenantId, id, trx);
      if (!a || !yonetir(user, a.ownerId)) throw hata.notFound();
      // Sahip listeye yazılmaz (zaten görür); tekrar eden kimlik tek sayılır
      const istenen = [...new Set(dto.viewerIds)].filter((x) => x !== a.ownerId);
      if (istenen.length) {
        const gecerli = await this.repo.adaylar(user.tenantId, a.ownerId, { ids: istenen, limit: istenen.length });
        if (gecerli.length !== istenen.length) throw hata.invalidViewers();
      }
      const fark = await this.repo.yaz(trx, { surveyId: id, mode: dto.mode, viewerIds: istenen, by: user.userId });
      if (a.mode === dto.mode && !fark.added.length && !fark.removed.length) return;
      await this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'report.accessChanged',
        subjectType: 'survey',
        subjectId: id,
        meta: { from: a.mode, to: dto.mode, added: fark.added, removed: fark.removed },
        ip,
      });
    });
    return this.get(user, id);
  }

  private async sahibin(user: SessionUser, id: string) {
    if (!ID.test(id)) throw hata.notFound();
    const a = await this.repo.anket(user.tenantId, id);
    if (!a || !yonetir(user, a.ownerId)) throw hata.notFound();
    return a;
  }
}

/** Erişimi sahip ve süper yönetici yönetir */
function yonetir(user: SessionUser, ownerId: string): boolean {
  return ownerId === user.userId || user.isSuperAdmin;
}
