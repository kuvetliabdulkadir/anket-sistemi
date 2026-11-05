// Çeviri altyapısı. Ekranlarda metin doğrudan yazılmaz: t('fill.intro.start') gibi anahtar kullanılır.
// ICU biçimi: sayılar ve çoğullar için {count, plural, ...} yazılabilir (tasarım 2.6).
import i18n from 'i18next';
import ICU from 'i18next-icu';
import { initReactI18next } from 'react-i18next';
import common from './tr/common.json';
import fill from './tr/fill.json';
import panel from './tr/panel.json';
import admin from './tr/admin.json';

export function initI18n() {
  if (i18n.isInitialized) return i18n;
  i18n
    .use(ICU)
    .use(initReactI18next)
    .init({
      lng: 'tr',
      fallbackLng: 'tr',
      // Her dosya bir "namespace": common (ortak), fill (doldurma), panel, admin (Yöneticiler, Ayarlar, Loglar)
      resources: { tr: { common, fill, panel, admin } },
      defaultNS: 'common',
      interpolation: { escapeValue: false }, // React zaten kaçış yapıyor (XSS koruması)
      returnNull: false,
    });
  return i18n;
}

export { useTranslation, Trans } from 'react-i18next';
export type { TFunction } from 'i18next';

/** Tarih biçimi: Türkiye saatine göre, kullanıcının dilinde (ör. "30 Ekim 2026") */
export function formatDate(iso: string, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' }) {
  return new Intl.DateTimeFormat(i18n.language || 'tr', { timeZone: 'Europe/Istanbul', ...opts }).format(new Date(iso));
}

/** Göreli zaman (ör. "2 saat önce", "3 gün önce"); bir haftadan eskiyse tarih yazılır */
export function formatRelative(iso: string) {
  const diff = (new Date(iso).getTime() - Date.now()) / 1000; // saniye, geçmiş için eksi
  const abs = Math.abs(diff);
  const rtf = new Intl.RelativeTimeFormat(i18n.language || 'tr', { numeric: 'auto' });
  if (abs < 60) return rtf.format(0, 'second');
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
  if (abs < 7 * 86400) return rtf.format(Math.round(diff / 86400), 'day');
  return formatDate(iso, { day: 'numeric', month: 'long', year: 'numeric' });
}

/** Tarih + saat (ör. "1 Kasım 2026 09:00") */
export function formatDateTime(iso: string) {
  return formatDate(iso, { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
