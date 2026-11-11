// Panelin ortam ayarları: dış adresler ve API kaynağı (sahte / gerçek).
// Değerler .env.local dosyasından gelir; yoksa geliştirme varsayılanı kullanılır.

/** Doldurma uygulaması (gerçekte https://anket.ozbag.com) */
export const FILL_URL: string = import.meta.env.VITE_FILL_URL ?? 'http://localhost:5174';
export const FILL_ORIGIN = new URL(FILL_URL).origin;

/**
 * API kaynağı:
 * - `mock`: uçlara sahte API (MSW) cevap verir; tanıtım sürümü böyle çalışır.
 * - `live`: hiç sahte cevap kurulmaz, her istek gerçek backend'e gider.
 *
 * Ayar yazılmamışsa: geliştirmede (`npm run dev`) `mock`, DERLENMİŞ sürümde `live`.
 * Derlenmiş sürümün varsayılanı bilerek gerçek API: ayarı unutan biri canlıya sahte
 * verili ve rol değiştiricisi açık bir panel koymasın. Tanıtım sürümünü derlemek için
 * `VITE_API_MODE=mock` açıkça yazılır.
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

/**
 * Tanıtıma özel arayüz (rol değiştirici, örnek portal sayfası, sahte olay düğmesi).
 * Gerçek API'ye geçince kendiliğinden kapanır; ayrıca VITE_DEMO=false ile de kapatılabilir.
 */
export const DEMO: boolean = API_MODE === 'mock' && import.meta.env.VITE_DEMO !== 'false';
