// Panelin ortam ayarları: dış adresler ve API kaynağı (sahte / gerçek).
// Değerler .env.local dosyasından gelir; yoksa geliştirme varsayılanı kullanılır.

/** Doldurma uygulaması (gerçekte https://anket.ozbag.com) */
export const FILL_URL: string = import.meta.env.VITE_FILL_URL ?? 'http://localhost:5174';
export const FILL_ORIGIN = new URL(FILL_URL).origin;

/**
 * API kaynağı:
 * - `mock`: uçlara sahte API (MSW) cevap verir; backend'i yapılmamış ekranlar böyle çalışır.
 * - `live`: hiç sahte cevap kurulmaz, her istek gerçek backend'e gider.
 *
 * Ayar yazılmamışsa: geliştirmede (`npm run dev`) `mock`, DERLENMİŞ sürümde `live`.
 * Derlenmiş sürümün varsayılanı bilerek gerçek API: ayarı unutan biri canlıya sahte
 * verili panel koymasın.
 */
const istenenMod: string | undefined = import.meta.env.VITE_API_MODE;
export const API_MODE: 'mock' | 'live' =
  istenenMod === 'live' || istenenMod === 'mock' ? istenenMod : import.meta.env.PROD ? 'live' : 'mock';

/**
 * `mock` modunda gerçek backend'e bırakılacak uç grupları (virgülle ayrılır).
 * Örnek: `VITE_LIVE_GROUPS=me,people` → oturum ve kişiler gerçek, geri kalanı sahte.
 * Grup adları: @anket/api/mock içindeki MOCK_GROUPS listesi.
 */
export const LIVE_GROUPS: string[] = (import.meta.env.VITE_LIVE_GROUPS ?? '')
  .split(',')
  .map((s: string) => s.trim())
  .filter(Boolean);
