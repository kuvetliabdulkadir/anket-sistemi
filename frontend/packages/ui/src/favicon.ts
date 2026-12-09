// Sekme ikonu: panel temasına (kökteki data-theme) ve kurum logosuna göre seçilir.
// Logo yoksa Özbağ amblemi (koyu temada açık renkli eşi), logo varsa o; koyu temada koyu logo yüklüyse o.
// Tema değişince kendiliğinden güncellenir (data-theme izlenir).
const AMBLEM = '/anket-mark.svg';
const AMBLEM_KOYU = '/anket-mark-dark.svg';

let acikLogo: string | null = null;
let koyuLogo: string | null = null;

/** BrandLogo logo durumunu bildirir: yüklenen logo adresleri, logo yoksa null. */
export function ikonKaynak(acik: string | null, koyu: string | null) {
  acikLogo = acik;
  koyuLogo = acik ? koyu : null;
  ikonGuncelle();
}

function ikonGuncelle() {
  const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) return;
  const koyuTema = document.documentElement.dataset.theme === 'dark';
  const hedef = acikLogo ? (koyuTema && koyuLogo ? koyuLogo : acikLogo) : koyuTema ? AMBLEM_KOYU : AMBLEM;
  if (link.getAttribute('href') === hedef) return;
  link.setAttribute('href', hedef);
  // Kurum logosu PNG de olabilir: tür yalnız amblemde yazılır
  if (acikLogo) link.removeAttribute('type');
  else link.type = 'image/svg+xml';
}

if (typeof document !== 'undefined') {
  new MutationObserver(ikonGuncelle).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
}
