// Kurum logosu: Ayarlar → Genel'de yüklenen logo (GET /api/branding/logo, girişsiz).
// Logo yüklenmemişse (404) ya da açılamazsa Özbağ logosu gösterilir.
// Yüklenirken resim görünmez tutulur: önce Özbağ logosu görünüp sonra değişmesin.
//
// Yenileme: logo kaydedilince logoYenile() çağrılır → açık sayfadaki bütün logolar yeniden
// istenir. Diğer kullanıcılar sayfayı yenileyince/açınca görür (sunucu no-cache + ETag).
import { useEffect, useState } from 'react';
import { Logo } from './Logo';

const ADRES = '/api/branding/logo';
const OLAY = 'anket:logo';
let surum = 0;

/** Logo değişti: bu sayfadaki BrandLogo'lar yeniden yüklensin. */
export function logoYenile() {
  surum += 1;
  window.dispatchEvent(new Event(OLAY));
}

interface Props {
  className?: string;
  label?: string;
}

export function BrandLogo(props: Props) {
  const [v, setV] = useState(surum);
  useEffect(() => {
    const dinle = () => setV(surum);
    window.addEventListener(OLAY, dinle);
    return () => window.removeEventListener(OLAY, dinle);
  }, []);
  // key: sürüm değişince durum sıfırlanır (silinen logo → Özbağ, yeni logo → yeni resim)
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

function Resim({ className = '', label = 'Özbağ Kuyumculuk', v }: Props & { v: number }) {
  const [durum, setDurum] = useState<'yukleniyor' | 'var' | 'yok'>('yukleniyor');
  const src = v ? `${ADRES}?v=${v}` : ADRES;
  if (durum === 'yok') return <Logo className={className} label={label} />;
  return (
    <span className={`logo brand-logo ${className}`.trim()}>
      <img
        src={src}
        alt={label}
        onLoad={() => { setDurum('var'); ikonAyarla(src); }}
        onError={() => { setDurum('yok'); ikonAyarla(null); }}
        style={durum === 'yukleniyor' ? { visibility: 'hidden' } : undefined}
      />
    </span>
  );
}
