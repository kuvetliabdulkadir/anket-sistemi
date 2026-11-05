// Panelin dış adresleri (ortam değişkeninden; yoksa geliştirme varsayılanı).
/** Doldurma uygulaması (gerçekte https://anket.ozbag.com) */
export const FILL_URL: string = import.meta.env.VITE_FILL_URL ?? 'http://localhost:5174';
export const FILL_ORIGIN = new URL(FILL_URL).origin;
