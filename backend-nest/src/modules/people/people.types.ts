// Kişi uçlarının yanıt tipleri. Karşılığı frontend/packages/api/src/people.ts —
// alan adları ve biçimleri birebir aynı olmalı, ekran bu tipleri doğrudan kullanıyor.
//
// SÖZLEŞMEDEN SAPMA (onaylandı): portal kaldırıldığı için `hasPortal` ve `portalSub`
// alanları YOK. Portal kimliği ile kurulan "panele giren kullanıcı = hangi kişi" bağı
// artık people.persons.user_id kolonunda duruyor.

/**
 * Kişi türü (şemadaki people.person_type).
 *
 * GEÇİŞ: tür yerini çoklu role bırakıyor (bkz. `roles`). Kolon ve bu tip, rolü bilmeyen
 * kod yolları (gönderim, rapor, Excel) çevrilene kadar duruyor ve kişinin İLK rolünün
 * kopyası sayılıyor. Yeni kod `roles` okumalı.
 */
/** Rol kodu (people.roles.code). Sabit üçlü değil: kurum kendi rolünü ekleyebilir. */
export type PersonType = string;

/** Kaydın nereden geldiği (şemadaki people.person_source). */
export type PersonSource = 'manual' | 'excel' | 'integration';

/** Listedeki bir satır. */
export interface PersonListItem {
  id: string;
  firstName: string;
  lastName: string;
  type: PersonType;
  /** Kişinin taşıdığı rol kodları (people.roles.code), sıralı. `type` bunların ilki. */
  roles: string[];
  unitId: string;
  unitName: string;
  /** "•••• 4567"; numarası yoksa null. Açık numara ayrı uçtan, izinle alınır. */
  phoneMasked: string | null;
  /** Sicil no / cari kod. */
  externalRef: string | null;
  smsOk: boolean;
  whatsappOk: boolean;
  /** E-postayla anket daveti alabilir mi (053; "abonelikten çık" kapatır). */
  emailOk: boolean;
  source: PersonSource;
  active: boolean;
  updatedAt: string;
}

/** GET /api/people yanıtı. */
export interface PeopleListResult {
  items: PersonListItem[];
  total: number;
  pageSize: number;
  /** "Telefonu açık görme" izni: ekran satırdaki Göster düğmesini buna göre çizer. */
  canRevealPhone: boolean;
  /** Birim seçicide yeni birim açılabilsin mi. */
  canManageUnits: boolean;
}

/**
 * Çakışma bildiriminde gösterilen kayıt. Kapsam dışı bir kayıtla çakışıldığında ad, birim
 * ve kimlik GİZLENİR (boş gelir): "şu kişide bu numara var" demek, yöneticinin görmeye
 * yetkisi olmayan bir kişiyi ifşa etmek olurdu. Son 4 hane ile kaynak yine verilir,
 * yoksa kullanıcı neden kaydedemediğini hiç anlamaz.
 */
export interface PersonRef {
  id: string;
  name: string;
  unit: string;
  phoneLast4: string | null;
  source: PersonSource;
  active: boolean;
}

/** POST /api/people/check yanıtı (tasarım 7.6.4). */
export interface DuplicateCheck {
  /** Kesin çakışma: kayıt engellenir. */
  conflicts: { field: 'phone' | 'externalRef'; person: PersonRef }[];
  /** Olası tekrar (aynı birimde aynı ad): kullanıcı karar verir. */
  similar: PersonRef[];
  /** Aynı kişi pasif olarak duruyor: "aktifleştirilsin mi?" */
  inactive: PersonRef | null;
  /** Düzenlemede kimlik değişikliği; null = sorun yok. */
  identity: 'blocked' | 'typeChange' | 'reasonRequired' | null;
  /**
   * Ad Türkçe kurala göre düzeltildiyse yeni hâli ("aHMET" → "Ahmet").
   * `phone` YALNIZ kullanıcı bu istekte numara yazdıysa dolu gelir; düzenlemede alan boş
   * bırakılıp mevcut numara korunduğunda null döner — kayıtlı numarayı yanıtta geri vermek,
   * "Telefonu açık görme" iznini atlatmak olurdu.
   */
  normalized: { firstName: string; lastName: string; phone: string | null };
  /** Yazılan telefon biçimi geçersiz. */
  phoneInvalid: boolean;
}

/** Geçmiş satırı (alan adı ve değerler Türkçeye çevrilmiş hâlde). */
export interface HistoryRow {
  at: string;
  by: string;
  /** "Ad", "Soyad", "Telefon", "Birim", "Durum"… */
  field: string;
  from: string;
  to: string;
  reason: string | null;
}

/** Toplu işlem sonucu: kaçı yapıldı, kaçı atlandı (kilitli, kapsam dışı, zaten öyle). */
export interface BulkResult {
  done: number;
  skipped: number;
}

/** Kişi çekmecesi. */
export interface PersonDetail extends PersonListItem {
  email: string | null;
  /** Kişinin üye olduğu statik gruplar. */
  groupIds: string[];
  /** Aynı anda düzenleme kontrolü (updated_at). */
  version: string;
  /** Entegrasyondan gelen kayıtta kimlik alanları panelden değiştirilemez. */
  locked: boolean;
  /** Numaraya / adrese konmuş gönderim engelleri; izin anahtarlarından ayrıdır. */
  blocks: ChannelBlock[];
}

/**
 * Gönderim engeli: invalid_number (SMS ve WhatsApp), not_on_whatsapp (14 gün), invalid_email.
 * Numara / adres değişince kendiliğinden geçersizleşir; panelden de kaldırılabilir.
 */
export interface ChannelBlock {
  channel: 'sms' | 'whatsapp' | 'email';
  reason: string;
  since: string;
  /** Süreli engelde bitiş; kalıcıysa null */
  until: string | null;
}
