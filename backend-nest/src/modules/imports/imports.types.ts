// İçe aktarma uçlarının yanıt tipleri. Karşılığı frontend/packages/api/src/imports.ts —
// alan adları ve biçimleri birebir aynı olmalı, ekran bu tipleri doğrudan kullanıyor.
import type { PersonType } from '../people/people.types.js';
import type { RowStatus } from '../sync/sync.types.js';

/** Önizlemedeki tek satır. */
export interface RowResult {
  rowNo: number;
  status: RowStatus;
  name: string;
  errors: { column: string; value: string; message: string }[];
  warnings: string[];
  candidates: { id: string; name: string; unit: string; phoneLast4: string | null }[];
}

/** POST /api/imports/preview yanıtı. */
export interface PeopleImportPreview {
  /** Aktarım partisinin kimliği; commit ve missing uçlarında kullanılır. */
  id: string;
  counts: { valid: number; warning: number; error: number; unchanged: number; duplicate: number };
  rows: RowResult[];
  /** Aynı içerik daha önce yüklendiyse ilk yüklemenin zamanı. */
  previousUpload: string | null;
}

/** POST /api/imports/:id/commit yanıtı. */
export interface ImportResult {
  id: string;
  added: number;
  updated: number;
  unchanged: number;
  skipped: number;
  deactivated: number;
  skippedRows: { rowNo: number; reason: string }[];
}

/**
 * Kaydedilmiş dosya düzeni.
 *
 * SÖZLEŞMEDEN SAPMA (onaylandı 2026-11-13): sözleşmede olmayan `by` ve `at` alanları
 * eklendi. Düzen kuruma ait, herkes görüyor; listede kimin kaydettiği ve tarihi görünsün
 * diye. Ekran bu alanları henüz çizmiyor, fazla alan zarar vermiyor.
 */
export interface ImportLayout {
  id: string;
  name: string;
  headers: string[];
  columns: Record<string, string>;
  values: Record<string, Record<string, string>>;
  by: string | null;
  at: string;
}

/** Geçmiş listesindeki satır. */
export interface ImportHistoryRow {
  id: string;
  at: string;
  fileName: string;
  by: string;
  kind: 'import' | 'deactivate';
  added: number;
  updated: number;
  skipped: number;
  deactivated: number;
  status: 'done' | 'partial';
}

/** POST /api/imports/deactivate/preview yanıtı. */
export interface DeactivatePreview {
  id: string;
  toDeactivate: { rowNo: number; name: string; unit: string }[];
  alreadyInactive: number;
  notFound: { rowNo: number; value: string }[];
  /** Entegrasyon kaydı: kaynağında kapatılmalı. */
  lockedSource: { rowNo: number; name: string }[];
  duplicateInFile: { rowNo: number; value: string }[];
  /**
   * Ada göre eşleştirmede birden fazla kişiye uyan satırlar. PASİFE ALINMAZ: hangisi
   * olduğu belli değilken birini kapatmak yanlış kişiyi kapatmak olur.
   */
  ambiguous: { rowNo: number; value: string; matches: { name: string; unit: string }[] }[];
}

/** Dosyada olmayanların sayısı (ekranda onay kutusunun yanında görünür). */
export interface MissingCount {
  count: number;
}

/** Satır raporu. */
export interface ImportReport {
  rows: { rowNo: number; result: string }[];
}

/** Pasife alma sihirbazının anahtarı. 'name' = ad + soyad. */
export type DeactivateKey = 'externalRef' | 'phone' | 'name';

/** Parti üst verisi (column_map içinde taşınan iş türü). */
export interface BatchMeta {
  kind: 'import' | 'deactivate';
  key?: DeactivateKey;
  columns?: Record<string, string>;
  type?: PersonType | '';
}
