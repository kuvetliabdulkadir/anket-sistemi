// Birim aktarma uçlarının iş kuralları. Kişi aktarımıyla (imports.service.ts) aynı iki
// aşama, ayrı servis: satır kuralları, eşleştirme ve pasife alma kararı bambaşka.
//
//   1. preview — satırlar ham hâliyle people.import_rows'a yazılır, parti
//      entity='units', state='ready' olur ve fark planı gösterilir. Ağaca DOKUNULMAZ.
//   2. commit  — plan YENİDEN kurulur (arada ağaç değişmiş olabilir) ve tek
//      transaction'da uygulanır. Parti state='applied' olur.
//
// Pasife alma ayrı bir sihirbaz değil: "dosyada olmayanları kapat" onayı commit
// gövdesinde gelir. Adaylar uygulamadan ÖNCE hesaplanır; sonra hesaplansa dosyadan
// yeni eklenen birimler de "dosyada yok" sayılırdı.
import { HttpStatus, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { ApiError } from '../../../common/http/api-error.js';
import { IdempotencyService, requestHash } from '../../../common/http/idempotency.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { PermissionsService } from '../../auth/services/permissions.service.js';
import type { Scope } from '../../auth/lib/scope.js';
import { SyncRepository } from '../../sync/repositories/sync.repository.js';
import { UnitApplyService, type UnitApplyResult } from '../../sync/services/unit-apply.service.js';
import { buildUnitPlan } from '../../sync/lib/unit-plan.js';
import type { PlannedUnitRow, SourceUnitRow } from '../../sync/unit-sync.types.js';
import type { UnitCommitDto, UnitPreviewDto } from '../dto/unit-import.dto.js';
import type { ImportHistoryRow, ImportReport } from '../imports.types.js';
import type { UnitImportPreview, UnitMissingList, UnitRowResult } from '../unit-imports.types.js';

const unitImportErrors = {
  notFound: () => new ApiError(HttpStatus.NOT_FOUND, 'IMPORT_NOT_FOUND'),
  /** Parti zaten uygulanmış: ikinci kez uygulanamaz (sayaçlar ve geçmiş bozulur). */
  applied: () => new ApiError(HttpStatus.CONFLICT, 'IMPORT_ALREADY_APPLIED'),
  keyRequired: () => new ApiError(HttpStatus.BAD_REQUEST, 'IDEMPOTENCY_KEY_REQUIRED'),
};

@Injectable()
export class UnitImportsService {
  constructor(
    private readonly repo: SyncRepository,
    private readonly applier: UnitApplyService,
    private readonly perms: PermissionsService,
    private readonly idem: IdempotencyService,
  ) {}

  // --- Önizleme ---

  async preview(user: SessionUser, dto: UnitPreviewDto): Promise<UnitImportPreview> {
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
    const satirlar: SourceUnitRow[] = dto.rows;
    const plan = await this.planla(user, yetki.scope, satirlar);

    const ozet = this.hashOf(dto.hash);
    // Kendisini bulmasın diye parti YAZILMADAN önce sorulur.
    const oncesi = await this.repo.previousUpload(user.tenantId, ozet);

    const batchId = await this.repo.transaction(async (trx) => {
      const id = await this.repo.insertBatch(trx, {
        tenantId: user.tenantId,
        createdBy: user.userId,
        source: 'excel',
        entity: 'units',
        fileName: dto.fileName,
        contentHash: ozet,
        columnMap: { kind: 'import' },
        errorCt: plan.rows.filter((r) => r.status === 'error').length,
      });

      await this.repo.insertRows(
        trx,
        id,
        satirlar.map((s, i) => ({
          rowNo: s.rowNo,
          raw: s,
          outcome: null,
          errors: plan.rows[i].errors.length > 0 ? plan.rows[i].errors : null,
        })),
      );

      return id;
    });

    return {
      id: batchId,
      counts: plan.counts,
      rows: plan.rows.map((r) => this.satir(r)),
      previousUpload: oncesi ? oncesi.toISOString() : null,
    };
  }

  /** Dosyada olmayan birimler: ekran bu listeyi onay kutusunun altında gösteriyor. */
  async missing(user: SessionUser, batchId: string): Promise<UnitMissingList> {
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
    const { parti, plan } = await this.partiPlani(user, yetki.scope, batchId);
    if (parti.state === 'applied') throw unitImportErrors.applied();

    const birimler = await this.adaylar(user, yetki.scope, plan.rows);
    return {
      count: birimler.length,
      blocked: birimler.filter((b) => b.blocked).length,
      units: birimler,
    };
  }

  // --- Uygulama ---

  async commit(
    user: SessionUser,
    batchId: string,
    dto: UnitCommitDto,
    key: string | null,
    ip: string | null,
  ): Promise<UnitApplyResult> {
    if (!key) throw unitImportErrors.keyRequired();

    return this.idem.run(
      user.tenantId,
      key,
      requestHash({ batchId, dto }),
      async (): Promise<UnitApplyResult> => {
        const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
        const { parti, plan } = await this.partiPlani(user, yetki.scope, batchId);
        if (parti.state === 'applied') throw unitImportErrors.applied();

        // Pasife alma adayları transaction'dan ÖNCE hesaplanır: dosyadan yeni eklenecek
        // birimler henüz yok, bu yüzden listeye karışmazlar.
        // İçi dolu birimler de listeye konur: uygulama katmanı transaction içinde
        // yeniden bakıp onları atlıyor ve sebebiyle raporluyor (kullanıcının kararı).
        const adaylar = dto.deactivateMissing
          ? await this.adaylar(user, yetki.scope, plan.rows)
          : [];

        return this.repo.transaction(async (trx) => {
          const sonuc = await this.applier.apply(trx, user, batchId, plan.rows, ip);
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

          await this.repo.finishBatch(trx, batchId, {
            added: sonuc.created,
            updated: sonuc.updated,
            skipped: sonuc.skipped,
            deactivated,
            errors: plan.rows.filter((r) => r.status === 'error').length,
            state: 'applied',
          });

          return { id: batchId, ...sonuc, deactivated, skippedRows: atlanan };
        });
      },
    );
  }

  // --- Geçmiş ---

  /** Yalnız birim partileri; kişi aktarımları kendi geçmişinde kalır. */
  async history(user: SessionUser): Promise<ImportHistoryRow[]> {
    const rows = await this.repo.batches(user.tenantId, 'units');
    return rows.map((b) => ({
      id: b.id,
      at: b.at.toISOString(),
      fileName: b.file_name ?? '',
      // Zamanlanmış entegrasyon çalışmasında başlatan kullanıcı yok.
      by: b.by ?? 'Sistem',
      kind: 'import',
      added: b.added_ct,
      updated: b.updated_ct,
      skipped: b.skipped_ct,
      deactivated: b.deactivated_ct,
      status: b.skipped_ct > 0 || b.error_ct > 0 ? 'partial' : 'done',
    }));
  }

  /** Satır satır sonuç. Metinler burada üretilir; veritabanında kod duruyor. */
  async report(user: SessionUser, batchId: string): Promise<ImportReport> {
    const parti = await this.repo.batchById(user.tenantId, batchId);
    if (!parti || parti.entity !== 'units') throw unitImportErrors.notFound();

    const rows = await this.repo.rowsOfBatch(user.tenantId, batchId);
    return { rows: rows.map((r) => ({ rowNo: r.row_no, result: this.sonucMetni(r.outcome) })) };
  }

  // --- Ortak yardımcılar ---

  /** Okumaları toplu yapar ve planı kurar. */
  private async planla(user: SessionUser, scope: Scope, satirlar: readonly SourceUnitRow[]) {
    const lookup = await this.repo.loadUnitLookup(user.tenantId, scope);
    return buildUnitPlan([...satirlar], lookup);
  }

  /** Partinin kayıtlı satırlarından planı TAZE kurar. */
  private async partiPlani(user: SessionUser, scope: Scope, batchId: string) {
    const parti = await this.repo.batchById(user.tenantId, batchId);
    if (!parti || parti.entity !== 'units') throw unitImportErrors.notFound();

    const satirlar = (await this.repo.rawRowsOfBatch(user.tenantId, batchId)).map(
      (r) => r.raw as SourceUnitRow,
    );
    return { parti, plan: await this.planla(user, scope, satirlar) };
  }

  /** Dosyada geçmeyen aktif birimler. Hatalı satırın eşleşmesi de "dosyada var" sayılır. */
  private adaylar(user: SessionUser, scope: Scope, rows: PlannedUnitRow[]) {
    const eslesenler = rows.map((r) => r.matchId).filter((x): x is string => !!x);
    return this.repo.missingUnits(user.tenantId, scope, eslesenler);
  }

  /** Ekrana giden satır: planın iç alanları (matchId, write) dışarıya verilmez. */
  private satir(r: PlannedUnitRow): UnitRowResult {
    return {
      rowNo: r.rowNo,
      status: r.status,
      name: r.name,
      errors: r.errors,
      warnings: r.warnings,
    };
  }

  private sonucMetni(outcome: string | null): string {
    switch (outcome) {
      case 'created':
        return 'Eklendi';
      case 'updated':
        return 'Güncellendi';
      case 'unchanged':
        return 'Değişmedi';
      case 'skipped':
        return 'Atlandı';
      default:
        // Parti uygulanmadıysa satırın sonucu henüz yok.
        return 'Bekliyor';
    }
  }

  /**
   * Dosya parmak izi. İstemci hangi biçimde gönderirse göndersin (hex, base64) aynı
   * içerik aynı özeti versin diye gelen değerin kendisi sha256'lanır.
   */
  private hashOf(deger: string): Buffer {
    return createHash('sha256').update(deger).digest();
  }
}
