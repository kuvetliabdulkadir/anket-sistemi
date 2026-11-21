// Kurum logosu: Ayarlar → Genel'de yüklenen logo (GET /api/branding/logo, girişsiz).
// Logo yüklenmemişse (404) ya da açılamazsa Özbağ logosu gösterilir.
// Yüklenirken resim görünmez tutulur: önce Özbağ logosu görünüp sonra değişmesin.
import { useState } from 'react';
import { Logo } from './Logo';

const ADRES = '/api/branding/logo';

interface Props {
  className?: string;
  label?: string;
}

export function BrandLogo({ className = '', label = 'Özbağ Kuyumculuk' }: Props) {
  const [durum, setDurum] = useState<'yukleniyor' | 'var' | 'yok'>('yukleniyor');
  if (durum === 'yok') return <Logo className={className} label={label} />;
  return (
    <span className={`logo brand-logo ${className}`.trim()}>
      <img
        src={ADRES}
        alt={label}
        onLoad={() => setDurum('var')}
        onError={() => setDurum('yok')}
        style={durum === 'yukleniyor' ? { visibility: 'hidden' } : undefined}
      />
    </span>
  );
}
