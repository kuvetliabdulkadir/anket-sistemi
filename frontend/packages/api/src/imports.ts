// Excel ile kişi içe aktarma ve pasife alma API'si — tasarım 7.6.2. Dosya tarayıcıda okunur ve kolonları eşlenir;
// eşlenmiş satırlar sunucuda doğrulanır (aynı bütünlük kuralları, 7.6.4). Sistem tahminle sessizce kayıt yapmaz:
// her dönüşüm önizlemede görünür, olası tekrarlar için kullanıcı karar verir.
import { apiFetch } from './client';
import type { PersonType } from './dispatchWizard';

/** Eşlenmiş bir dosya satırı (değerler ham; normalleştirme sunucuda yapılır ve önizlemede gösterilir) */
export interface ImportRow {
  rowNo: number; // dosyadaki satır numarası
  firstName: string;
  lastName: string;
  phone: string;
  externalRef: string;
  unit: string; // birim kimliği (değer eşlemesinden) ya da boş
  unitRaw: string; // dosyadaki yazılış (hata mesajı için)
  type: PersonType | '';
  typeRaw: string;
  email: string;
  group: string; // statik grup adı (isteğe bağlı)
  // İletişim izinleri, ham hücre ("Evet" / "Hayır", 1/0). Kolon yoksa gönderilmez; boş = izin değişmez.
  smsOk?: string;
  waOk?: string;
  emailOk?: string;
  warnings: string[]; // istemcide oluşan uyarılar (ör. ad bölme, iki numara)
}

export type RowStatus = 'new' | 'update' | 'unchanged' | 'error' | 'duplicate';

export interface RowResult {
  rowNo: number;
  status: RowStatus;
  name: string; // normalleştirilmiş ad soyad
  errors: { column: string; value: string; message: string }[];
  warnings: string[]; // "Ad değişecek: 'Ayse' → 'Ayşe'", "Birim değişecek"
  candidates: { id: string; name: string; unit: string; phoneLast4: string | null }[]; // olası tekrar
}

export interface PeopleImportPreview {
  id: string; // önizleme kimliği (commit'te kullanılır)
  counts: { valid: number; warning: number; error: number; unchanged: number; duplicate: number };
  rows: RowResult[];
  previousUpload: string | null; // aynı içerik daha önce yüklendiyse zamanı
}

export type DupDecision = 'update' | 'new' | 'skip';

export interface ImportCommit {
  mode: 'upsert' | 'onlyNew';
  decisions: Record<number, { action: DupDecision; targetId?: string }>; // olası tekrar satırları
  deactivateMissing: { unitId: string; type: PersonType | '' } | null;
}

export interface ImportResult {
  id: string;
  added: number;
  updated: number;
  unchanged: number;
  skipped: number;
  deactivated: number;
  skippedRows: { rowNo: number; reason: string }[];
}

/** Kaydedilmiş dosya düzeni: aynı başlıklı dosyada kolon ve değer eşlemeleri kendiliğinden uygulanır */
export interface ImportLayout {
  id: string;
  name: string;
  headers: string[];
  columns: Record<string, string>; // dosya başlığı → sistem alanı
  values: Record<string, Record<string, string>>; // alan → dosya değeri → sistem değeri
}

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

/* ---------- Excel ile pasife al ---------- */

/** Eşleşme anahtarı. 'name' = ad + soyad; dosyada sicil ve telefon yoksa kullanılır. */
export type DeactivateKey = 'externalRef' | 'phone' | 'name';

/** Pasife alma satırı. `unit` yalnız 'name' anahtarında ve varsa gelir (daraltıcı). */
export interface DeactivateValue {
  rowNo: number;
  value: string;
  unit?: string;
}

export interface DeactivatePreview {
  id: string;
  toDeactivate: { rowNo: number; name: string; unit: string }[];
  alreadyInactive: number;
  notFound: { rowNo: number; value: string }[];
  lockedSource: { rowNo: number; name: string }[]; // entegrasyon kaydı: kaynağında kapatılmalı
  duplicateInFile: { rowNo: number; value: string }[];
  /**
   * Ada göre eşleştirmede birden fazla kişiye uyan satırlar. Bu satırlar PASİFE ALINMAZ:
   * hangisi olduğu belli değilken birini kapatmak yanlış kişiyi kapatmak olur. Kullanıcı
   * dosyaya sicil ekler ya da o kişileri kartından elle kapatır.
   */
  ambiguous: { rowNo: number; value: string; matches: { name: string; unit: string }[] }[];
}

export const importsApi = {
  layouts: () => apiFetch<ImportLayout[]>('/imports/layouts'),
  saveLayout: (l: Omit<ImportLayout, 'id'>) => apiFetch<ImportLayout>('/imports/layouts', { method: 'POST', body: l }),
  preview: (body: { fileName: string; hash: string; rows: ImportRow[] }) => apiFetch<PeopleImportPreview>('/imports/preview', { method: 'POST', body }),
  /** Dosyada olmayan kişilerden kaç tanesi pasife alınır (kapsam seçimine göre) */
  missingCount: (previewId: string, unitId: string, type: PersonType | '') =>
    apiFetch<{ count: number }>(`/imports/${previewId}/missing?unitId=${unitId}&type=${type}`),
  commit: (previewId: string, body: ImportCommit, idempotencyKey: string) =>
    apiFetch<ImportResult>(`/imports/${previewId}/commit`, { method: 'POST', body, idempotencyKey }),
  history: () => apiFetch<ImportHistoryRow[]>('/imports'),
  report: (id: string) => apiFetch<{ rows: { rowNo: number; result: string }[] }>(`/imports/${id}/report`),
  deactivatePreview: (body: { fileName: string; key: DeactivateKey; values: DeactivateValue[] }) =>
    apiFetch<DeactivatePreview>('/imports/deactivate/preview', { method: 'POST', body }),
  deactivateCommit: (previewId: string, idempotencyKey: string) =>
    apiFetch<{ deactivated: number }>(`/imports/deactivate/${previewId}/commit`, { method: 'POST', idempotencyKey }),
};
