// Ayarlar uçlarının tipleri. Karşılığı frontend/packages/api/src/settings.ts
//
// FAZ 1 KAPSAMI (karar 2026-11-13): yalnız Genel ve Saklama sekmeleri gerçek.
// SMS sağlayıcısı, WhatsApp, doldurma ekranı, anket kategorileri, rapor etiketleri ve
// olay içe aktarma kendi fazlarını bekliyor; portal sekmesi de portalın tamamen
// kaldırılması kararına bağlı. O uçlar panelde sahte API'de duruyor.
//
// Değerler sys.settings'te anahtar/değer olarak tutuluyor (jsonb). Tablo zaten vardı,
// göç gerekmedi.

/** Genel sekmesi. */
export interface GeneralSettings {
  companyName: string;
  /** Logo: data: URL. Dosya yükleme Faz 2'de (sys.files); şimdilik metin olarak saklanır. */
  logo: string | null;
  /** Koyu tema logosu; yoksa koyu temada da `logo` gösterilir. */
  logoDark: string | null;
  language: 'tr'; // yalnız Türkçe
  timezone: string;
  /**
   * Rapor eşiğinin ALT SINIRI (tasarım K3): gönderimde seçilen eşik bunun altına
   * inemez. 3–10 arası, varsayılan 5.
   */
  thresholdFloor: number;
  /** Fotoğraf sorusunda soru başına seçilebilecek en çok fotoğraf: 1–10, varsayılan 3. */
  photoMaxPerQuestion: number;
  /** Doldurma ekranının yardım çekmecesinde görünür. */
  supportContact: string;
  /** Aksiyon takibi açık mı (kapalıyken action.* izinleri düşer; kayıtlar silinmez). */
  actionsEnabled: boolean;
}

/**
 * Doldurma ekranı sekmesi. Metinler YENİ boş anketlere varsayılan olarak girer (anket sahibi
 * kendi anketinde değiştirir); logo konumu doldurma ekranının üst barına uygulanır.
 */
export interface FillScreenSettings {
  welcome: string;
  thanks: string;
  logoPosition: LogoKonumu;
}
export const LOGO_KONUMLARI = ['left', 'center', 'hidden'] as const;
export type LogoKonumu = (typeof LOGO_KONUMLARI)[number];
export const DOLDURMA_METNI_EN_UZUN = 400;

export const DOLDURMA_ANAHTAR: Record<keyof FillScreenSettings, string> = {
  welcome: 'fill.welcome',
  thanks: 'fill.thanks',
  logoPosition: 'fill.logo_position',
};

/** Saklama sekmesi: süreler YIL olarak gösterilir, şemada GÜN tutulur. */
export type RetentionKind =
  'people' | 'users' | 'surveys' | 'responses' | 'audit';
export type RetentionSettings = Record<RetentionKind, number>; // 0 = süresiz, pozitif değer = gün.

/** Yaklaşan kalıcı silme: pasife alınmış ve süresi dolmak üzere olan kayıtlar. */
export interface UpcomingPurge {
  kind: RetentionKind;
  label: string;
  count: number;
  purgeAt: string;
}

/**
 * Ekrandaki sürenin (gün) sys.settings'teki karşılığı. Bir "tür" birden fazla anahtarı
 * sürüyor: kullanıcı saklama süresini yıl olarak bir kez seçiyor, arka planda ilgili
 * gün anahtarlarının hepsi yazılıyor.
 */
export const SAKLAMA_ANAHTARLARI: Record<RetentionKind, string[]> = {
  people: ['retention.person_days'],
  users: ['retention.user_days', 'retention.role_days'],
  // Anket ve yanıt saklama süreleri Faz 2–3'te kullanılacak; ayar bugünden tutuluyor.
  surveys: ['retention.survey_days', 'retention.template_days'],
  responses: ['retention.response_days'],
  audit: ['retention.audit_days'],
};

/** Varsayılanlar (gün). 013_retention_functions.sql'deki değerlerle aynı. */
export const SAKLAMA_VARSAYILAN: Record<RetentionKind, number> = {
  people: 365,
  users: 365,
  surveys: 365,
  responses: 365,
  audit: 730,
};

/** Sınırlar (gün): en az 1 ay, en çok 10 yıl; loglar en az 1 yıl (şemadaki kural). */
export const SAKLAMA_EN_AZ_GUN = 30;
export const SAKLAMA_EN_FAZLA_GUN = 3650;
export const SAKLAMA_LOG_EN_AZ_GUN = 365;
/** En az 1 yıl saklanan türler: loglar (yasal) ve kişi/kullanıcı (gece temizliği zaten en az
 *  365 gün bekliyor; ekran daha kısasını seçtirseydi verdiği söz tutulmazdı). */
export const SAKLAMA_YIL_EN_AZ: readonly RetentionKind[] = ['audit', 'people', 'users'];
