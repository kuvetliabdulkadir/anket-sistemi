// Birim aktarma uçlarının yanıt tipleri. Sözleşme (Adım 5) bu dosyayı birebir
// yansıtacak: alan adları ve biçimleri aynı olmalı, ekran bu tipleri doğrudan kullanıyor.
import type { PlanCounts, RowError, RowStatus } from '../sync/sync.types.js';
import type { MissingUnit } from '../sync/unit-sync.types.js';

/** Önizlemedeki tek satır. Kişi tarafındaki RowResult'ın birim karşılığı. */
export interface UnitRowResult {
  rowNo: number;
  status: RowStatus;
  name: string;
  errors: RowError[];
  warnings: string[];
}

/** POST /api/imports/units/preview yanıtı. */
export interface UnitImportPreview {
  /** Aktarım partisinin kimliği; missing ve commit uçlarında kullanılır. */
  id: string;
  counts: PlanCounts;
  rows: UnitRowResult[];
  /** Aynı içerik daha önce yüklendiyse ilk yüklemenin zamanı. */
  previousUpload: string | null;
}

/**
 * GET /api/imports/units/:id/missing yanıtı. Kişi tarafı yalnız sayı döndürüyor;
 * burada liste de geliyor, çünkü birim kapatmak tek tek gözden geçirilir ve bir kısmı
 * (içinde kişi/alt birim olanlar) hiç kapatılamaz.
 */
export interface UnitMissingList {
  count: number;
  /** Bunların kaçı kapatılamıyor. */
  blocked: number;
  units: MissingUnit[];
}
