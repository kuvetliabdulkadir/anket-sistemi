// Doldurma uygulamasının ortam ayarları: API kaynağı (sahte / gerçek) ve panel adresi.
// Değerler .env.local dosyasından gelir; yoksa geliştirme varsayılanı kullanılır.

/** Panel adresi (önizleme penceresinin kökeni doğrulanırken kullanılır) */
export const PANEL_ORIGIN: string = import.meta.env.VITE_PANEL_ORIGIN ?? 'http://localhost:5173';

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
 * Bu uygulama yalnız `fill` grubunu kullanır: `VITE_LIVE_GROUPS=fill` → doldurma uçları gerçek.
 */
export const LIVE_GROUPS: string[] = (import.meta.env.VITE_LIVE_GROUPS ?? '')
  .split(',')
  .map((s: string) => s.trim())
  .filter(Boolean);

/**
 * Tanıtıma özel senaryo sayfası (/tanitim).
 * Gerçek API'ye geçince kendiliğinden kapanır; ayrıca VITE_DEMO=false ile de kapatılabilir.
 */
export const DEMO: boolean = API_MODE === 'mock' && import.meta.env.VITE_DEMO !== 'false';
