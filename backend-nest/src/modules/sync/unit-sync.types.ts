// Birim senkronunun tipleri. Kişi tarafıyla (sync.types.ts) aynı kalıp, ayrı dosya:
// alanlar bambaşka, tek dosyada tutmak ikisini de okunmaz yapardı.
//
// Ortak olan ne varsa oradan alınır (RowError, RowStatus, PlanCounts): ekran iki akışı
// aynı bileşenlerle çiziyor, sayaçlar ve satır durumları bu yüzden aynı kalmalı.
import type { PlanCounts, RowError, RowStatus } from './sync.types.js';

/**
 * Kaynaktan gelen tek birim satırı. Alan adları sözleşmedeki UnitImportRow ile birebir.
 * Üst birim DOSYADAKİ başka bir satır olabileceği için kimlik değil, serbest metin
 * (kod ya da ad) gelir; çözümü plan yapar.
 */
export interface SourceUnitRow {
  rowNo: number;
  /** Birim adı; zorunlu. */
  name: string;
  /** Kurumun kendi kodu; isteğe bağlı ama varsa eşleştirmenin birinci anahtarı. */
  code: string;
  /** Üst birimin kodu ya da adı. Boşsa satır kök birime bağlanır. */
  parentRef: string;
  /** Birim türünün adı ("Departman"); yeni birimde zorunlu. */
  typeRaw: string;
  address: string;
  city: string;
  contact: string;
  /** Kaynakta oluşan uyarılar (kırpılan boşluk, tanınmayan kolon…). */
  warnings: string[];
}

/** Eşleşme aranırken bakılan var olan birim. */
export interface ExistingUnit {
  id: string;
  name: string;
  code: string | null;
  parent_id: string | null;
  path: string;
  depth: number;
  type_id: string;
  status: 'active' | 'passive';
  address: string | null;
  city: string | null;
  contact: string | null;
  /** Doğrudan bu birime bağlı aktif kişi; pasife alma kararında gerekir. */
  active_people: number;
  /** Aktif alt birim sayısı; aynı sebeple. */
  active_children: number;
}

/**
 * Plan kurulurken gereken bütün okumalar. Satır başına sorgu yok: depo katmanı
 * bunları toplu okur, çekirdek saf kalır ve testte sahte veriyle çalışır.
 */
export interface UnitLookup {
  /** Kimlik → birim (bütün kiracı ağacı). */
  all: Map<string, ExistingUnit>;
  /** Normalleştirilmiş kod → birim. Kod kurum genelinde tekil. */
  byCode: Map<string, ExistingUnit>;
  /** "üstKimliği|sadeleştirilmiş ad" → birim. Kodsuz birimler böyle eşleşir. */
  byParentAndName: Map<string, ExistingUnit>;
  /** Sadeleştirilmiş ad → o ada sahip birimler; üst birim adla aranırken kullanılır. */
  byName: Map<string, ExistingUnit[]>;
  /** Kurumun kök birimi (depth 0). Üst birimi boş satırlar buraya bağlanır. */
  root: ExistingUnit | null;
  /** Sadeleştirilmiş tür adı → tür kimliği. */
  types: Map<string, string>;
  /** Yöneticinin kapsamındaki birim kimlikleri; boş küme = kurum geneli. */
  scope: Set<string>;
}

/** Yazma adımına giden değerler. */
export interface UnitWrite {
  name: string;
  code: string | null;
  typeId: string;
  /** Üst, var olan bir birimse kimliği. */
  parentId: string | null;
  /** Üst, DOSYADAKİ başka bir satırsa onun sıra numarası; yazma sırasını bu belirler. */
  parentRowNo: number | null;
  address: string | null;
  city: string | null;
  contact: string | null;
}

/** Planın tek satırı. */
export interface PlannedUnitRow {
  rowNo: number;
  status: RowStatus;
  name: string;
  errors: RowError[];
  warnings: string[];
  /** Güncellenecek birimin kimliği; yeni birimde ve hatalı satırda null. */
  matchId: string | null;
  write: UnitWrite | null;
}

export interface UnitSyncPlan {
  rows: PlannedUnitRow[];
  counts: PlanCounts;
}

/** Dosyada olmayan birimler: pasife alma önizlemesinin satırı. */
export interface MissingUnit {
  id: string;
  name: string;
  /** Ekranda gösterilen yol: "Merkez > Üretim > Kalite". Veritabanı path'i değil. */
  path: string;
  /** Kapatma sırası için: yaprak önce kapanır, böylece üstü de boşalır. */
  depth: number;
  /** Pasife alınabilir mi; alınamıyorsa sebebi doludur. */
  blocked: boolean;
  activePeople: number;
  activeChildren: number;
}
