// Kurum adı: GET /api/branding (girişsiz, Ayarlar → Genel → Şirket adı).
// Sekme başlığı, giriş sayfası ve logo yüklenmemişken üst çubuktaki yazı bunu kullanır.
// Ad bir kez istenir, bütün bileşenler paylaşır; markaYenile() ile yeniden istenir (kayıttan sonra).
// hasLogo: logo yüklü mü; false ise BrandLogo resmi istemez (404 gürültüsü olmaz).
// hasLogoDark: koyu tema logosu yüklü mü; yoksa koyu temada da açık logo gösterilir.
import { useEffect, useState } from 'react';

const ADRES = '/api/branding';
const OLAY = 'anket:marka';
const SAKLA = 'anket:logo-var';
let ad: string | null = null;

/** Son yanıttaki logo bilgisi tarayıcıda saklanır: yükleme ekranı yanıtı beklemeden doğru görseli gösterir. */
function saklananOku(): { logo: boolean; koyu: boolean } {
  try {
    const v = localStorage.getItem(SAKLA);
    return { logo: v === '1' || v === '2', koyu: v === '2' };
  } catch {
    return { logo: false, koyu: false };
  }
}
function sakla(logo: boolean, koyu: boolean) {
  try {
    localStorage.setItem(SAKLA, logo ? (koyu ? '2' : '1') : '0');
  } catch {
    /* gizli sekme vb.: saklanamazsa ilk açılış davranışı sürer */
  }
}

// Kayıt yoksa (ilk açılış) logo yok sayılır: yükleme ekranında Özbağ amblemi görünür.
const ilk = saklananOku();
/** undefined: yanıt bekleniyor; null: sunucu söylemedi (resim denenir) */
let logoVar: boolean | null | undefined = ilk.logo;
let koyuLogoVar = ilk.koyu;
let istek: Promise<string> | null = null;

type MarkaYaniti = { companyName?: string; hasLogo?: boolean; hasLogoDark?: boolean };

/** Adı sunucudan ister (açık istek varsa onu bekler). Hata olursa boş ad. */
export function markaYukle(): Promise<string> {
  istek ??= fetch(ADRES, { credentials: 'same-origin' })
    .then((r): Promise<MarkaYaniti> | MarkaYaniti => (r.ok ? r.json() : {}))
    .catch((): MarkaYaniti => ({}))
    .then((b) => {
      const v = (b.companyName ?? '').trim();
      ad = v;
      logoVar = typeof b.hasLogo === 'boolean' ? b.hasLogo : null;
      koyuLogoVar = b.hasLogoDark === true;
      if (logoVar !== null) sakla(logoVar, koyuLogoVar);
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

/** Logo yüklü mü: true/false (yanıt gelene kadar son saklanan değer), sunucu söylemediyse null. */
export function useLogoVar(): boolean | null | undefined {
  const [v, setV] = useState(logoVar);
  useEffect(() => {
    const dinle = () => setV(logoVar);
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

/** Koyu tema logosu yüklü mü (yanıt gelene kadar false). */
export function useKoyuLogoVar(): boolean {
  const [v, setV] = useState(koyuLogoVar);
  useEffect(() => {
    const dinle = () => setV(koyuLogoVar);
    window.addEventListener(OLAY, dinle);
    void markaYukle().then(dinle);
    return () => window.removeEventListener(OLAY, dinle);
  }, []);
  return v;
}
