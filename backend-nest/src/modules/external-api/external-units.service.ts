// Dış API birim/bayi aktarımı (POST /api/external/units — kapsam: units:write).
// Şirket sistemi (ÇİP/ERP) tüm birim/bayi ağacını tek seferde push edebilir.
// Aynı senkron çekirdeği kullanılır (buildUnitPlan + UnitApplyService); çalışma
// people.import_batches tablosuna source = 'push', entity = 'units' olarak yazılır,
// böylece paneldeki "Birimler → İçe aktarmalar" geçmişinde ve raporunda görünür.
import { createHash } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { ApiError } from '../../common/http/api-error.js';
import type { SessionUser } from '../auth/repositories/auth.repository.js';
import { PermissionsService } from '../auth/services/permissions.service.js';
import { buildUnitPlan } from '../sync/lib/unit-plan.js';
import { SyncRepository } from '../sync/repositories/sync.repository.js';
import { UnitApplyService } from '../sync/services/unit-apply.service.js';
import type { RowError, RowStatus } from '../sync/sync.types.js';
import type { SourceUnitRow } from '../sync/unit-sync.types.js';

export interface DisBirimSatirGirdisi {
  name?: string;
  code?: string;
  /** Üst birimin kodu ya da adı (boşsa köke bağlanır). `parent` veya `parentCode` kabul edilir. */
  parent?: string;
  parentCode?: string;
  /** Birim türü adı (ör. "Bayi", "Bölge"); boşsa gövdedeki defaultType kullanılır. */
  type?: string;
  address?: string;
  city?: string;
  contact?: string;
}

export interface DisBirimGirdisi {
  rows: DisBirimSatirGirdisi[];
  defaultType?: string;
  deactivateMissing?: boolean;
}

export interface DisBirimSonucu {
  batchId: string;
  received: number;
  created: number;
  updated: number;
  moved: number;
  unchanged: number;
  skipped: number;
  deactivated: number;
  errors: { row: number; name: string; status: RowStatus; errors: RowError[] }[];
  skippedRows: { rowNo: number; reason: string }[];
}

const hata = {
  running: () => new ApiError(HttpStatus.CONFLICT, 'SYNC_RUNNING'),
  validation: (f: Record<string, string>) =>
    new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', f),
};

@Injectable()
export class ExternalUnitsService {
  /** Aynı kurumda eşzamanlı iki birim push'u üst üste binmesin. */
  private readonly calisan = new Set<string>();

  constructor(
    private readonly sync: SyncRepository,
    private readonly applier: UnitApplyService,
    private readonly perms: PermissionsService,
  ) {}

  async push(
    user: SessionUser,
    girdi: DisBirimGirdisi,
    ip: string | null,
  ): Promise<DisBirimSonucu> {
    // Boş liste ile pasife alma emniyeti: yanlışlıkla tüm boş birimleri kapatmasın.
    if (girdi.deactivateMissing === true && girdi.rows.length === 0) {
      throw hata.validation({ rows: 'required' });
    }
    if (this.calisan.has(user.tenantId)) throw hata.running();
    this.calisan.add(user.tenantId);

    try {
      const varsayilanTur = (girdi.defaultType ?? '').trim();
      const satirlar: SourceUnitRow[] = girdi.rows.map((r, i) => ({
        rowNo: i + 1,
        name: (r.name ?? '').trim(),
        code: (r.code ?? '').trim(),
        parentRef: (r.parent ?? r.parentCode ?? '').trim(),
        typeRaw: (r.type ?? '').trim() || varsayilanTur,
        address: (r.address ?? '').trim(),
        city: (r.city ?? '').trim(),
        contact: (r.contact ?? '').trim(),
        warnings: [],
      }));

      const scope = (await this.perms.forUser(user.userId, true)).scope;
      const lookup = await this.sync.loadUnitLookup(user.tenantId, scope);
      const plan = buildUnitPlan([...satirlar], lookup);

      const hataliSatirlar = plan.rows.filter(
        (r) => r.status === 'error' || r.status === 'duplicate',
      );
      const hataSayisi = plan.rows.filter((r) => r.status === 'error').length;
      const gecerliSayisi = satirlar.length - hataliSatirlar.length;

      // Pasife alma adayları transaction'dan ÖNCE hesaplanır: bu turda yeni eklenenler
      // "listede yok" sayılmaz. Tüm satırlar hatalıysa hiçbir birim pasife alınmaz.
      const eslesenler = plan.rows
        .map((r) => r.matchId)
        .filter((x): x is string => !!x);
      const adaylar =
        girdi.deactivateMissing === true && gecerliSayisi > 0
          ? await this.sync.missingUnits(user.tenantId, scope, eslesenler)
          : [];

      const ozet = createHash('sha256')
        .update(JSON.stringify(satirlar))
        .digest();

      return await this.sync.transaction(async (trx) => {
        const batchId = await this.sync.insertBatch(trx, {
          tenantId: user.tenantId,
          createdBy: user.userId,
          source: 'push',
          entity: 'units',
          fileName: null,
          contentHash: ozet,
          columnMap: { kind: 'import' },
          errorCt: hataSayisi,
        });

        await this.sync.insertRows(
          trx,
          batchId,
          satirlar.map((s, i) => ({
            rowNo: s.rowNo,
            raw: s,
            outcome: null,
            errors: plan.rows[i].errors.length > 0 ? plan.rows[i].errors : null,
          })),
        );

        const sonuc = await this.applier.apply(
          trx,
          user,
          batchId,
          plan.rows,
          ip,
          'integration',
        );
        const atlanan = [...sonuc.skippedRows];
        let deactivated = 0;

        if (adaylar.length > 0) {
          const kapatma = await this.applier.deactivateMissing(
            trx,
            user,
            batchId,
            adaylar.map((b) => ({ id: b.id, name: b.name, depth: b.depth })),
            ip,
          );
          deactivated = kapatma.deactivated;
          atlanan.push(...kapatma.skippedRows);
        }

        await this.sync.finishBatch(trx, batchId, {
          added: sonuc.created,
          updated: sonuc.updated,
          skipped: sonuc.skipped,
          deactivated,
          errors: hataSayisi,
          state: 'applied',
        });

        return {
          batchId,
          received: satirlar.length,
          created: sonuc.created,
          updated: sonuc.updated,
          moved: sonuc.moved,
          unchanged: plan.counts.unchanged,
          skipped: sonuc.skipped,
          deactivated,
          errors: hataliSatirlar.map((r) => ({
            row: r.rowNo,
            name: r.name,
            status: r.status,
            errors: r.errors,
          })),
          skippedRows: atlanan,
        };
      });
    } finally {
      this.calisan.delete(user.tenantId);
    }
  }
}
