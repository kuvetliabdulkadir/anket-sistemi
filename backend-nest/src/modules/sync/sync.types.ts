// Senkron çekirdeğinin tipleri. Çekirdek kaynaktan bağımsız: Excel de, ileride ERP/CRM
// bağlantısı da aynı satır biçimini verir ve aynı planı alır.
// Tasarım: docs/Dış Veri Bağlantısı — Nasıl Çekilecek, Nereye Yazılacak.md
import type { PersonSource, PersonType } from '../people/people.types.js';

/**
 * Kaynaktan gelen tek satır. Alan adları sözleşmedeki ImportRow ile birebir
 * (frontend/packages/api/src/imports.ts): Excel'de kolon eşlemesi tarayıcıda yapılıyor,
 * sunucuya zaten eşlenmiş satır geliyor.
 */
export interface SourceRow {
  rowNo: number;
  firstName: string;
  lastName: string;
  phone: string;
  externalRef: string;
  /** Birim KİMLİĞİ (değer eşlemesinden) ya da boş. */
  unit: string;
  /** Dosyadaki yazılış; yalnız hata mesajında görünür. */
  unitRaw: string;
  type: PersonType | '';
  typeRaw: string;
  email: string;
  /** Statik grup adı; isteğe bağlı. */
  group: string;
  /** İletişim izinleri, ham hücre. Kolon yoksa ya da boşsa izin değişmez. */
  smsOk?: string;
  waOk?: string;
  emailOk?: string;
  /** Kaynakta oluşan uyarılar (ad bölme, hücrede iki numara…). */
  warnings: string[];
}

/** Eşleşme aranırken bakılan var olan kayıt. */
export interface ExistingRow {
  id: string;
  type: PersonType;
  /** Kişinin bugünkü rol kodları; dosyadaki rol bunlarda yoksa EKLENİR. */
  roles: string[];
  first_name: string;
  last_name: string;
  external_ref: string | null;
  unit_id: string;
  unit_name: string;
  /** Birim kodu; ada göre eşleştirmede "birim" daraltıcısı adı da kodu da kabul eder. */
  unit_code: string | null;
  phone_bidx: Buffer | null;
  phone_last4: string | null;
  source: PersonSource;
  status: 'active' | 'passive';
  /** Kapsam denetimi için birim yolu. */
  unit_path: string;
  // --- Aşağıdakiler planı ilgilendirmez, yazma adımı için taşınır ---
  // İzin kolonu boşsa güncellemede var olan değerin KORUNMASI gerekiyor,
  // yoksa Excel yüklemek kişinin SMS izinlerini ve e-postasını sıfırlar.
  sms_ok: boolean;
  wa_ok: boolean;
  email_ok: boolean;
  email_enc: Buffer | null;
}

/** Olası tekrar bildiriminde gösterilen kayıt (sözleşmedeki RowResult.candidates). */
export interface CandidateRef {
  id: string;
  name: string;
  unit: string;
  phoneLast4: string | null;
}

/**
 * Plan kurulurken gereken bütün veritabanı okumaları. Satır satır sorgu YOK: depo
 * katmanı bunları toplu okur, çekirdek saf kalır ve testte sahte veriyle çalışır.
 */
export interface SyncLookup {
  /** Kiracının bütün birimleri: kimlik → ad + aktif mi. */
  units: Map<string, { name: string; active: boolean }>;
  /** Yöneticinin kapsamındaki birim kimlikleri. */
  scope: Set<string>;
  /** Yöneticinin kişi türü sınırı (rol kodları); yoksa/null sınır yok. */
  types?: string[] | null;
  /** Sicil / cari kod (normalleştirilmiş) → eşleşen kayıt. */
  byRef: Map<string, ExistingRow>;
  /** Telefon kör indeksi (hex) → o numaraya sahip kayıtlar (pasifler dahil). */
  byPhone: Map<string, ExistingRow[]>;
  /** "birimKimliği|sadeleşmiş ad" → aynı birimde aynı adlı AKTİF kişiler. */
  sameName: Map<string, CandidateRef[]>;
}

export type RowStatus = 'new' | 'update' | 'unchanged' | 'error' | 'duplicate';

/** Satır hatası; sözleşmedeki RowResult.errors ile aynı biçim. */
export interface RowError {
  column: string;
  value: string;
  message: string;
}

/** Planın tek satırı: ekrana giden kısım + uygulama adımının ihtiyaç duyduğu değerler. */
export interface PlannedRow {
  rowNo: number;
  status: RowStatus;
  /** Normalleştirilmiş ad soyad. */
  name: string;
  errors: RowError[];
  warnings: string[];
  candidates: CandidateRef[];
  /** Güncellenecek kaydın kimliği; yeni kayıtta ve hatalı satırda null. */
  matchId: string | null;
  /** Yazılacak değerler (normalleştirilmiş). Hatalı satırda null. */
  write: RowWrite | null;
}

/** Yazma adımına giden normalleştirilmiş değerler. Şifreleme apply katmanında yapılır. */
export interface RowWrite {
  type: PersonType;
  firstName: string;
  lastName: string;
  /** Normalleştirilmiş numara (+905…) ya da null. */
  phone: string | null;
  externalRef: string | null;
  email: string | null;
  unitId: string;
  group: string;
  /** İzinler; null = dosyada değer yok (yenide varsayılan, güncellemede var olan). */
  smsOk: boolean | null;
  waOk: boolean | null;
  emailOk: boolean | null;
}

/** Önizleme sayaçları (sözleşmedeki PeopleImportPreview.counts). */
export interface PlanCounts {
  valid: number;
  warning: number;
  error: number;
  unchanged: number;
  duplicate: number;
}

export interface SyncPlan {
  rows: PlannedRow[];
  counts: PlanCounts;
}
