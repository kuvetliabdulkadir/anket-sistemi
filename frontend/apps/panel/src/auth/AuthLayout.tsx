// Giriş ekranlarının ortak çerçevesi: ortada tek sütun, üstte logo, altta kart.
// Panel iskeleti (menü, üst çubuk) burada YOK: kullanıcı henüz içeride değil.
import type { ReactNode } from 'react';
import { useTranslation } from '@anket/i18n';
import { BrandLogo, useSirketAdi } from '@anket/ui';

interface Props {
  title: string;
  /** Başlığın altındaki bir cümlelik açıklama. */
  subtitle?: string;
  children: ReactNode;
  /** Kartın altındaki yardımcı bağlantı veya not. */
  footer?: ReactNode;
}

export function AuthLayout({ title, subtitle, children, footer }: Props) {
  const { t } = useTranslation('common');
  const sirket = useSirketAdi();
  return (
    <div className="authp">
      <main className="authp__box">
        <BrandLogo className="authp__logo" />
        <h1 className="authp__title">{title}</h1>
        {subtitle && <p className="authp__subtitle">{subtitle}</p>}
        <div className="authp__card">{children}</div>
        {footer && <div className="authp__footer">{footer}</div>}
      </main>
      <p className="authp__brand">{sirket || t('appName')}</p>
    </div>
  );
}
