// Kurum logosu: Ayarlar → Genel'de yüklenen logo (GET /api/branding/logo, girişsiz).
// Logo yüklenmemişse (404) ya da açılamazsa şirket adı yazı olarak gösterilir (ad da yoksa
// nötr amblem); yükleme ekranlarında (yedek="amblem") her zaman nötr amblem.
// Yüklenirken resim görünmez tutulur: önce yedek görünüp sonra değişmesin.
//
// Yenileme: Genel ayarlar kaydedilince logoYenile() çağrılır → açık sayfadaki bütün logolar ve
// şirket adı yeniden istenir. Diğer kullanıcılar sayfayı yenileyince/açınca görür (no-cache + ETag).
import { useEffect, useState } from 'react';
import { ClipboardCheck } from 'lucide-react';
import { markaYenile, useSirketAdi } from './brand';

const ADRES = '/api/branding/logo';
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
  /** Logo yoksa: şirket adı yazısı (varsayılan) ya da nötr amblem (yükleme ekranları) */
  yedek?: 'yazi' | 'amblem';
}

/** Kuruma özgü olmayan amblem: logo yüklenmemiş kurulumda yükleme ekranı. */
function NotrAmblem({ className = '', label }: { className?: string; label: string }) {
  return (
    <span className={`logo brand-logo brand-logo--mark ${className}`.trim()} role="img" aria-label={label}>
      <ClipboardCheck aria-hidden="true" />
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
  // key: sürüm değişince durum sıfırlanır (silinen logo → şirket adı, yeni logo → yeni resim)
  return <Resim key={v} v={v} {...props} />;
}

/** Sekme ikonu: kurum logosu varsa o, yoksa index.html'deki nötr amblem. */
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

function Resim({ className = '', label, yedek = 'yazi', v }: Props & { v: number }) {
  const sirket = useSirketAdi();
  const ad = label ?? sirket;
  const [durum, setDurum] = useState<'yukleniyor' | 'var' | 'yok'>('yukleniyor');
  const src = v ? `${ADRES}?v=${v}` : ADRES;
  if (durum === 'yok') {
    if (yedek === 'amblem' || !ad) return <NotrAmblem className={className} label={ad} />;
    return <span className={`logo brand-logo brand-logo--text ${className}`.trim()}>{ad}</span>;
  }
  return (
    <span className={`logo brand-logo ${className}`.trim()}>
      <img
        src={src}
        alt={ad}
        onLoad={() => { setDurum('var'); ikonAyarla(src); }}
        onError={() => { setDurum('yok'); ikonAyarla(null); }}
        style={durum === 'yukleniyor' ? { visibility: 'hidden' } : undefined}
      />
    </span>
  );
}
