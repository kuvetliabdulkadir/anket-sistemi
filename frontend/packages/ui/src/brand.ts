// Kurum adı: GET /api/branding (girişsiz, Ayarlar → Genel → Şirket adı).
// Sekme başlığı, giriş sayfası ve logo yüklenmemişken üst çubuktaki yazı bunu kullanır.
// Ad bir kez istenir, bütün bileşenler paylaşır; markaYenile() ile yeniden istenir (kayıttan sonra).
import { useEffect, useState } from 'react';

const ADRES = '/api/branding';
const OLAY = 'anket:marka';
let ad: string | null = null;
let istek: Promise<string> | null = null;

/** Adı sunucudan ister (açık istek varsa onu bekler). Hata olursa boş ad. */
export function markaYukle(): Promise<string> {
  istek ??= fetch(ADRES, { credentials: 'same-origin' })
    .then((r): Promise<{ companyName?: string }> | { companyName?: string } => (r.ok ? r.json() : {}))
    .then((b) => (b.companyName ?? '').trim())
    .catch(() => '')
    .then((v) => {
      ad = v;
      window.dispatchEvent(new Event(OLAY));
      return v;
    });
  return istek;
}

/** Şirket adı değişti: açık sayfadaki her yer yeni adı alsın. */
export function markaYenile() {
  istek = null;
  void markaYukle();
}

/** Şirket adı; yüklenene kadar ya da ayarda yoksa boş metin. */
export function useSirketAdi(): string {
  const [v, setV] = useState(ad ?? '');
  useEffect(() => {
    const dinle = () => setV(ad ?? '');
    window.addEventListener(OLAY, dinle);
    void markaYukle().then(dinle);
    return () => window.removeEventListener(OLAY, dinle);
  }, []);
  return v;
}

/** Sekme başlığı: "Şirket — ek"; ad yoksa yalnız ek. */
export function useSayfaBasligi(ek: string) {
  const sirket = useSirketAdi();
  useEffect(() => {
    document.title = sirket ? `${sirket} — ${ek}` : ek;
  }, [sirket, ek]);
}
