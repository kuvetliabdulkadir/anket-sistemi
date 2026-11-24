// Kurum ayarıyla kapatılabilen özellikler (Ayarlar → Genel).
// Aksiyonlar kapalıyken kullanıcının action.* izinleri etkin izinden düşer: menü, rapordaki
// "aksiyon aç" düğmeleri ve sunucu uçları birlikte kapanır; mevcut kayıtlar silinmez.
export const AKSIYON_AYARI = 'features.actions';

/** Ayar kapalıyken düşen izinler. */
export const aksiyonIzniMi = (kod: string): boolean =>
  kod.startsWith('action.');
