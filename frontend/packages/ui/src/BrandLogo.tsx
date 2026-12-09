// Kurum logosu: Ayarlar → Genel'de yüklenen logo (GET /api/branding/logo, girişsiz).
// Logo yüklenmemişse (/api/branding hasLogo:false) resim hiç istenmez, varsayılan Özbağ amblemi gösterilir;
// Ayarlar → Genel'den yeni logo yüklendiğinde tüm ekranlarda ve sekme ikonunda onun yerini alır.
// Yüklenirken resim görünmez tutulur: önce yedek görünüp sonra değişmesin.
//
// Yenileme: Genel ayarlar kaydedilince logoYenile() çağrılır → açık sayfadaki bütün logolar ve
// şirket adı yeniden istenir. Diğer kullanıcılar sayfayı yenileyince/açınca görür (no-cache + ETag).
//
// Koyu tema: koyu logo yüklüyse (hasLogoDark) ikinci bir <img> eklenir; hangisinin görüneceğine
// CSS karar verir ([data-theme] ile, ui.css). Koyu logo yoksa ya da açılamazsa açık logo kalır.
import { useEffect, useState } from 'react';
import { markaYenile, useKoyuLogoVar, useLogoVar, useSirketAdi } from './brand';

const ADRES = '/api/branding/logo';
const KOYU_ADRES = '/api/branding/logo-dark';
const OLAY = 'anket:logo';
let surum = 0;

/** Logo ya da şirket adı değişti: bu sayfadaki BrandLogo'lar ve ad yeniden yüklensin. */
export function logoYenile() {
  surum += 1;
  window.dispatchEvent(new Event(OLAY));
  markaYenile();
}

interface Props {
  className?: string;
  label?: string;
  /** Geriye dönük uyumluluk için korunur; logo yüklenmemişken her yerde Özbağ amblemi döner */
  yedek?: 'yazi' | 'amblem';
}

/** Varsayılan Özbağ amblemi (tek renk currentColor; açık/koyu temaya uyum sağlar). */
export function OzbagAmblem({ className = '', label = 'Özbağ' }: { className?: string; label?: string }) {
  return (
    <span className={`logo brand-logo brand-logo--mark ${className}`.trim()} role="img" aria-label={label}>
      <svg viewBox="0 0 49 36" fill="currentColor" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <path d="M7.68335 5.76213L5.10498 8.37183L7.68335 10.9815L10.2617 8.37183L7.68335 5.76213Z" />
        <path d="M21.9395 29.9664C21.3306 30.2559 20.6884 30.3138 20.0333 30.142C19.2712 29.9608 18.5127 29.5593 17.7783 28.9485C17.0937 28.3807 16.2633 27.6019 15.3093 26.6363L8.54614 19.791C7.57181 18.8048 6.79862 17.9587 6.24687 17.2751C5.65267 16.5411 5.2633 15.7809 5.08615 15.0208C4.91269 14.3484 4.9699 13.6947 5.25593 13.0783C5.45522 12.6506 5.75785 12.2042 6.15829 11.7485L4.55286 10.1235C3.19101 11.5243 2.1078 12.7813 1.33092 13.859C0.531892 14.9703 0.0890111 16.1806 0.0133527 17.4544C-0.0604603 18.5657 0.172049 19.6266 0.703503 20.609C1.26079 21.6382 2.32555 22.9531 3.87193 24.5182L10.6351 31.3635C12.1814 32.9287 13.4805 34.0082 14.4973 34.5704C15.468 35.1083 16.518 35.3437 17.6196 35.269C18.8763 35.1942 20.0757 34.7404 21.1829 33.9223C21.982 33.3302 22.8677 32.5775 23.8254 31.6773L22.0705 29.9011C22.0281 29.9235 21.9838 29.9459 21.9414 29.9664H21.9395Z" />
        <path d="M36.2093 29.3727C35.6022 29.6603 34.96 29.7182 34.3031 29.5464C33.541 29.3652 32.7881 28.9674 32.0629 28.3679C31.6144 27.9962 31.0941 27.5236 30.5091 26.9614C30.2138 26.6775 29.9038 26.3712 29.5772 26.0406L29.5089 25.9715L27.9146 24.3578L26.9255 23.3567L22.8159 19.1972C21.8619 18.2316 21.0942 17.3911 20.5314 16.6982C19.928 15.9548 19.5331 15.1891 19.3541 14.427C19.1806 13.7528 19.2378 13.099 19.5239 12.4864C19.5903 12.3426 19.6696 12.1969 19.7582 12.0494L18.0605 10.3311C17.0548 11.4106 16.23 12.3949 15.6007 13.2671C14.7998 14.3785 14.3569 15.5869 14.2831 16.8626C14.2093 17.9739 14.4418 19.0347 14.9733 20.0172C15.5287 21.0463 16.5953 22.3612 18.1417 23.9264L22.2402 28.0746L23.2311 29.0776L24.8347 30.7007L24.9048 30.7716C25.2278 31.0985 25.5396 31.4011 25.8404 31.685C26.979 32.7608 27.9625 33.534 28.7671 33.9785C29.7377 34.5165 30.7859 34.7499 31.8894 34.6771C33.1461 34.6024 34.34 34.1541 35.438 33.3454C36.5027 32.5591 37.7446 31.4627 39.1286 30.0843L37.5232 28.4594C37.0729 28.8647 36.6319 29.1728 36.2075 29.3746L36.2093 29.3727Z" />
        <path d="M12.3346 5.91187C12.9417 5.62423 13.5839 5.56633 14.2408 5.73817C15.0029 5.91934 15.7558 6.31717 16.481 6.91671C16.9294 7.28839 17.4498 7.76093 18.0348 8.32312C18.3301 8.60702 18.6401 8.91333 18.9667 9.24392L19.035 9.31303L20.6293 10.9268L21.6184 11.9279L25.728 16.0873C26.682 17.053 27.4497 17.8934 28.0125 18.5864C28.6159 19.3297 29.0108 20.0955 29.1898 20.8575C29.3633 21.5318 29.3061 22.1855 29.02 22.7981C28.9536 22.9419 28.8743 23.0876 28.7857 23.2352L30.4834 24.9535C31.4891 23.874 32.3139 22.8896 32.9432 22.0174C33.7441 20.9061 34.1869 19.6977 34.2608 18.422C34.3346 17.3107 34.1021 16.2498 33.5706 15.2674C33.0152 14.2383 31.9486 12.9234 30.4022 11.3582L26.3037 7.20995L25.3128 6.20697L23.7092 4.5839L23.6391 4.51293C23.3161 4.18607 23.0043 3.8835 22.7035 3.5996C21.5649 2.52378 20.5814 1.75054 19.7768 1.30601C18.8061 0.768103 17.758 0.534635 16.6545 0.607477C15.3978 0.682187 14.2039 1.13045 13.1059 1.93918C12.0412 2.7255 10.7993 3.82186 9.41528 5.20026L11.0207 6.82519C11.471 6.41989 11.912 6.11172 12.3346 5.91V5.91187Z" />
        <path d="M47.8407 14.6734C47.2834 13.6443 46.2186 12.3294 44.6723 10.7642L37.9091 3.91897C36.3628 2.3538 35.0636 1.27424 34.0469 0.712051C33.0762 0.174141 32.0262 -0.0611949 30.9246 0.0135149C29.6679 0.0882246 28.4685 0.542086 27.3613 1.36016C26.5622 1.95223 25.6765 2.70493 24.7188 3.60518L26.4737 5.38141C26.5161 5.35899 26.5604 5.33658 26.6028 5.31604C27.2118 5.02654 27.854 4.96864 28.5091 5.14047C29.2712 5.32164 30.0296 5.7232 30.764 6.33396C31.4487 6.90175 32.279 7.6806 33.2331 8.64622L39.9962 15.4915C40.9705 16.4777 41.7437 17.3238 42.2955 18.0073C42.8897 18.7414 43.279 19.5015 43.4562 20.2617C43.6297 20.9341 43.5725 21.5878 43.2864 22.2042C43.0871 22.6319 42.7845 23.0783 42.3841 23.534L43.9895 25.1589C45.3513 23.7581 46.4345 22.5011 47.2114 21.4235C48.0105 20.3121 48.4533 19.1018 48.529 17.828C48.6028 16.7167 48.3703 15.6559 47.8388 14.6734H47.8407Z" />
        <path d="M40.8608 24.3024L38.2825 26.9121L40.8608 29.5218L43.4392 26.9121L40.8608 24.3024Z" />
      </svg>
    </span>
  );
}

export function BrandLogo(props: Props) {
  const [v, setV] = useState(surum);
  useEffect(() => {
    const dinle = () => setV(surum);
    window.addEventListener(OLAY, dinle);
    return () => window.removeEventListener(OLAY, dinle);
  }, []);
  // key: sürüm değişince durum sıfırlanır (silinen logo → Özbağ amblemi, yeni logo → yeni resim)
  return <Resim key={v} v={v} {...props} />;
}

/** Sekme ikonu: kurum logosu varsa o, yoksa index.html'deki Özbağ amblemi. */
let varsayilanIkon: string | null = null;
function ikonAyarla(src: string | null) {
  const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) return;
  varsayilanIkon ??= link.getAttribute('href');
  const hedef = src ?? varsayilanIkon;
  if (!hedef || link.getAttribute('href') === hedef) return;
  link.setAttribute('href', hedef);
  link.type = src ? '' : 'image/svg+xml'; // kurum logosu PNG de olabilir
}

function Resim({ className = '', label, v }: Props & { v: number }) {
  const sirket = useSirketAdi();
  const ad = label ?? (sirket || 'Özbağ');
  const [durum, setDurum] = useState<'yukleniyor' | 'var' | 'yok'>('yukleniyor');
  const logoVar = useLogoVar();
  const koyuVar = useKoyuLogoVar();
  const [koyuHata, setKoyuHata] = useState(false);
  const src = v ? `${ADRES}?v=${v}` : ADRES;
  const koyuSrc = v ? `${KOYU_ADRES}?v=${v}` : KOYU_ADRES;
  const cift = koyuVar && !koyuHata;
  useEffect(() => { if (logoVar === false) ikonAyarla(null); }, [logoVar]);
  // Sunucu "logo yok" dediyse resim hiç istenmez
  if (durum === 'yok' || logoVar === false) {
    return <OzbagAmblem className={className} label={ad} />;
  }
  // Marka yanıtı gelene kadar resim istenmez (logo yoksa ilk açılışta da 404 olmasın)
  if (logoVar === undefined) return <span className={`logo brand-logo ${className}`.trim()} />;
  return (
    <span className={`logo brand-logo ${className}`.trim()}>
      <img
        src={src}
        alt={ad}
        className={cift ? 'brand-logo__light' : undefined}
        onLoad={() => { setDurum('var'); ikonAyarla(src); }}
        onError={() => { setDurum('yok'); ikonAyarla(null); }}
        style={durum === 'yukleniyor' ? { visibility: 'hidden' } : undefined}
      />
      {cift && (
        <img
          src={koyuSrc}
          alt={ad}
          className="brand-logo__dark"
          onError={() => setKoyuHata(true)}
          style={durum === 'yukleniyor' ? { visibility: 'hidden' } : undefined}
        />
      )}
    </span>
  );
}
