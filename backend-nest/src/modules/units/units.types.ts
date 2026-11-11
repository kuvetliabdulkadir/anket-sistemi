// Birim uçlarının yanıt tipleri. Karşılığı frontend/packages/api/src/units.ts —
// alan adları ve biçimleri birebir aynı olmalı, ekran bu tipleri doğrudan kullanıyor.
//
// Ayrı dosyada duruyorlar ki servis ve controller ikisi de aynı tanımı kullanabilsin
// (controller'ın dönüş tipi dışa açık bir isim olmak zorunda).

/** Ağaçtaki bir birim. */
export interface UnitNode {
  id: string;
  name: string;
  typeId: string;
  parentId: string | null;
  /** Kod yoksa boş string (arayüz boş alan bekliyor, null değil). */
  code: string;
  active: boolean;
  /** Doğrudan bu birime bağlı aktif kişi. */
  people: number;
  /** Alt birimlerle birlikte aktif kişi. */
  total: number;
}

/** Birim kartı: ağaç satırı + adres bilgileri + geçmiş. */
export interface UnitDetail extends UnitNode {
  address: string;
  city: string;
  contact: string;
  history: { at: string; by: string; text: string }[];
}

/** Birim türü (Şirket, Bina, Departman, Bayi…). */
export interface UnitType {
  id: string;
  name: string;
  /** Arayüzdeki ikon adı (lucide). */
  icon: string;
  /** "Bayi gibi davranır": müşteri bağlanabilir. */
  dealerLike: boolean;
}

/** GET /api/units yanıtı. */
export interface UnitTree {
  units: UnitNode[];
  types: UnitType[];
  /** "Birimleri yönet" izni var mı: ekran düzenleme butonlarını buna göre açar. */
  canManage: boolean;
  /**
   * Birim türlerini düzenleyebilir mi. Türler kurum genelidir; bu yüzden yalnız kapsamı
   * bütün kurumu kapsayan yönetici düzenler (dar kapsamlı birim yöneticisi düzenleyemez).
   */
  canManageTypes: boolean;
}
