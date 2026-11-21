// Tüm doldurma ekranlarının ortak düzeni: üst bar (logo + yardım), içerik, alttaki sabit butonlar.
import type { ReactNode } from 'react';
import { CircleHelp, Monitor, Moon, Sun } from 'lucide-react';
import { useTranslation } from '@anket/i18n';
import { BrandLogo, useThemePref, type ThemePref } from '@anket/ui';

interface Props {
  children: ReactNode;
  /** Üst barın altında görünen şerit (ilerleme çubuğu, uyarı bantları) */
  top?: ReactNode;
  /** Altta sabit duran butonlar (telefonda başparmak hizası) */
  footer?: ReactNode;
  onHelp?: () => void;
}

export function Layout({ children, top, footer, onHelp }: Props) {
  const { t } = useTranslation('fill');
  return (
    <div className="fill-page">
      <header className="fill-header">
        <BrandLogo className="fill-logo" />
        <div className="fill-header__actions">
          <ThemeToggle />
          {onHelp && (
            <button type="button" className="fill-icon-btn" aria-label={t('help.button')} onClick={onHelp}>
              <CircleHelp size={24} aria-hidden="true" />
            </button>
          )}
        </div>
      </header>
      {top}
      <main className={'fill-main' + (footer ? ' has-footer' : '')}>{children}</main>
      {footer && (
        <footer className="fill-footer">
          <div className="fill-footer__inner">{footer}</div>
        </footer>
      )}
    </div>
  );
}

/** Tema düğmesi: sistem → açık → koyu arasında döner. İkon geçerli tercihi gösterir.
 *  Panel'deki Topbar'ın ThemeToggle'ı ile aynı davranış (ortak @anket/ui tema kancası). */
const THEME_ORDER: ThemePref[] = ['system', 'light', 'dark'];
const THEME_ICON = { system: Monitor, light: Sun, dark: Moon } as const;
function ThemeToggle() {
  const { t } = useTranslation('fill');
  const [pref, setPref] = useThemePref();
  const Icon = THEME_ICON[pref];
  const next = () => setPref(THEME_ORDER[(THEME_ORDER.indexOf(pref) + 1) % THEME_ORDER.length]);
  return (
    <button type="button" className="fill-icon-btn" aria-label={t(`theme.${pref}`)} title={t(`theme.${pref}`)} onClick={next}>
      <Icon size={24} aria-hidden="true" />
    </button>
  );
}
