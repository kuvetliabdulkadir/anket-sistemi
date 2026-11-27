// Özbağ logosu (27 Kasım: ekranlar artık kullanmıyor; kurum logosu Ayarlar → Genel'den yüklenir). Tek renk SVG (currentColor); renk .logo { color: var(--primary) } ile
// gelir, böylece açık/koyu temaya uyar. Statik, derleme anında paketlenen, taranmış varlıklar.
//   Logo      = yatay kilit (amblem + OZBAG yazısı)
//   LogoMark  = yalnız amblem (yazısız) — yükleme ekranlarında kullanılır
import rawLogo from './ozbag-logo.svg?raw';
import rawMark from './ozbag-emblem.svg?raw';

interface Props {
  className?: string;
  label?: string;
}

export function Logo({ className = '', label = 'Özbağ Kuyumculuk' }: Props) {
  return (
    <span
      className={`logo ${className}`.trim()}
      role="img"
      aria-label={label}
      dangerouslySetInnerHTML={{ __html: rawLogo }}
    />
  );
}

export function LogoMark({ className = '', label = 'Özbağ Kuyumculuk' }: Props) {
  return (
    <span
      className={`logo ${className}`.trim()}
      role="img"
      aria-label={label}
      dangerouslySetInnerHTML={{ __html: rawMark }}
    />
  );
}
