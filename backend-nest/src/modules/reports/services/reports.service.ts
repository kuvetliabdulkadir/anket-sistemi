// Rapor uçlarının iş kuralları (Faz 4). 4.3a: liste.
import { Injectable } from '@nestjs/common';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { PermissionsService } from '../../auth/services/permissions.service.js';
import type { ReportListQueryDto } from '../dto/report-query.dto.js';
import {
  DURUM_TERS,
  listeOgesi,
  type ReportListItem,
  type ReportStatus,
} from '../lib/report-view.js';
import { ReportListRepository } from '../repositories/report-list.repository.js';

const DONEM_GUN: Record<string, number> = { '30d': 30, '90d': 90, year: 365 };

@Injectable()
export class ReportsService {
  constructor(
    private readonly perms: PermissionsService,
    private readonly listRepo: ReportListRepository,
  ) {}

  /** Durum verilmezse arşiv gizli (sözleşme). */
  async list(
    user: SessionUser,
    q: ReportListQueryDto,
  ): Promise<{ items: ReportListItem[] }> {
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
    const durum =
      q.status && q.status !== 'all'
        ? [DURUM_TERS[q.status as ReportStatus]]
        : ['live', 'closed'];
    const satirlar = await this.listRepo.list(
      user.tenantId,
      user.userId,
      yetki.scope,
      {
        states: durum,
        categoryId: q.categoryId ?? null,
        periodDays: q.period ? (DONEM_GUN[q.period] ?? null) : null,
      },
    );
    const simdi = new Date();
    return { items: satirlar.map((r) => listeOgesi(r, simdi)) };
  }
}
