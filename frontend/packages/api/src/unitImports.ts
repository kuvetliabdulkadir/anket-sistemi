// Excel ile birim ağacı içe aktarma API'si. Kişi aktarımından (imports.ts) ayrı uç
// ailesi: /api/imports/units/*. Dosya tarayıcıda okunur ve kolonları eşlenir; eşlenmiş
// satırlar sunucuda doğrulanır (elle birim eklemeyle aynı kurallar).
//
// İki fark kişi aktarımına göre:
//   1. Satırlar birbirine bağlı — üst birim dosyadaki başka bir satır olabilir.
//   2. "Dosyada olmayanları pasife al" ayrı sihirbaz değil, kayıt gövdesindeki onay.
//      İçinde aktif kişi ya da aktif alt birim olan birim KAPATILMAZ, atlanır.
import { apiFetch } from './client';
import type { ImportHistoryRow, RowStatus } from './imports';

/** Eşlenmiş bir dosya satırı (değerler ham; normalleştirme sunucuda yapılır) */
export interface UnitImportRow {
  rowNo: number; // dosyadaki satır numarası
  name: string;
  code: string; // kurumun kendi kodu; varsa eşleştirmenin birinci anahtarı
  parentRef: string; // üst birimin kodu ya da adı; boşsa satır köke bağlanır
  typeRaw: string; // birim türünün adı ("Departman")
  address: string;
  city: string;
  contact: string;
  warnings: string[]; // istemcide oluşan uyarılar (kırpılan boşluk, tanınmayan kolon)
}

export interface UnitRowResult {
  rowNo: number;
  status: RowStatus;
  name: string; // normalleştirilmiş ad
  errors: { column: string; value: string; message: string }[];
  warnings: string[]; // "Üst birim değişecek", "Kod eklenecek"
}

export interface UnitImportPreview {
  id: string; // önizleme kimliği (missing ve commit'te kullanılır)
  counts: { valid: number; warning: number; error: number; unchanged: number; duplicate: number };
  rows: UnitRowResult[];
  previousUpload: string | null; // aynı içerik daha önce yüklendiyse zamanı
}

/** Dosyada geçmeyen aktif birim. `blocked` ise kapatılamaz; sebebi sayılarda görünür. */
export interface MissingUnit {
  id: string;
  name: string;
  path: string; // ekranda gösterilen ad zinciri: "Merkez > Üretim > Kalite"
  depth: number; // kapatma sırası (yaprak önce); ekran kullanmıyor
  blocked: boolean;
  activePeople: number;
  activeChildren: number;
}

export interface UnitMissingList {
  count: number;
  blocked: number; // bunların kaçı kapatılamıyor
  units: MissingUnit[];
}

export interface UnitImportCommit {
  /** true gelirse dosyada olmayan (ve boş olan) birimler pasife alınır */
  deactivateMissing: boolean;
}

export interface UnitImportResult {
  id: string;
  created: number;
  updated: number;
  moved: number; // üst birimi değiştiği için taşınan birim sayısı
  skipped: number;
  deactivated: number;
  skippedRows: { rowNo: number; reason: string }[];
}

export const unitImportsApi = {
  preview: (body: { fileName: string; hash: string; rows: UnitImportRow[] }) =>
    apiFetch<UnitImportPreview>('/imports/units/preview', { method: 'POST', body }),
  /** Dosyada olmayan birimler: kapatılabilenler ve içi dolu olduğu için atlanacaklar */
  missing: (previewId: string) => apiFetch<UnitMissingList>(`/imports/units/${previewId}/missing`),
  commit: (previewId: string, body: UnitImportCommit, idempotencyKey: string) =>
    apiFetch<UnitImportResult>(`/imports/units/${previewId}/commit`, { method: 'POST', body, idempotencyKey }),
  history: () => apiFetch<ImportHistoryRow[]>('/imports/units'),
  report: (id: string) => apiFetch<{ rows: { rowNo: number; result: string }[] }>(`/imports/units/${id}/report`),
};
