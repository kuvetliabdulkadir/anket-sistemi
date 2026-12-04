// İnce üst bar (40px).
// Solda: (telefonda) menü düğmesi + sayfa adı. Sağda: tema, bildirim zili, kullanıcı menüsü.
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Bell, ChevronDown, Info, Menu, Monitor, Moon, Sun } from 'lucide-react';
import { authApi, type Me } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { BrandLogo, useThemePref, type ThemePref } from '@anket/ui';
import { can } from '../auth';
import { findMenuItem } from '../menu';
import { RecoveryCodesDialog } from '../auth/RecoveryCodesDialog';
import { NotificationsDrawer, useNotifications } from './NotificationsDrawer';
import { findPageInfo } from './pageInfo';
import { PageInfoDrawer } from './PageInfoDrawer';

interface Props {
  me: Me;
  onOpenMenu?: () => void; // yalnız menüsü olan kullanıcıda
}

export function Topbar({ me, onOpenMenu }: Props) {
  const { t } = useTranslation('panel');
  const location = useLocation();
  const item = findMenuItem(location.pathname);
  const pageInfo = findPageInfo(location.pathname, location.search);
  const canSeePageInfo = can(me, 'pageInfo.view') && !!pageInfo;
  const [notifOpen, setNotifOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [userOpen, setUserOpen] = useState(false);
  const unread = useNotifications().data?.filter((n) => !n.read).length ?? 0;

  // Sayfa değişince açık bilgi çekmecesini kapat
  useEffect(() => {
    setInfoOpen(false);
  }, [location.pathname]);

  return (
    <header className="topbar">
      <div className="topbar__left">
        {onOpenMenu && (
          <button type="button" className="icon-btn topbar__menu" aria-label={t('menu.open')} onClick={onOpenMenu}>
            <Menu size={20} />
          </button>
        )}
        {/* Kurum logosu: her hesapta görünür (Ayarlar → Genel) */}
        <BrandLogo className="topbar__logo" />
        <span className="topbar__crumb">{item ? t(`menu.${item.key}`) : location.pathname === '/etkinligim' ? t('topbar.myActivity') : ''}</span>
        {canSeePageInfo && (
          <button
            type="button"
            className="icon-btn topbar__info"
            aria-label={t('topbar.pageInfo')}
            title={t('topbar.pageInfo')}
            onClick={() => setInfoOpen(true)}
          >
            <Info size={18} />
          </button>
        )}
      </div>

      <div className="topbar__right">
        <ThemeToggle />
        <button type="button" className="icon-btn topbar__bell" aria-label={t('topbar.notifications')} onClick={() => setNotifOpen(true)}>
          <Bell size={20} />
          {unread > 0 && <span className="topbar__dot">{unread}</span>}
        </button>
        <UserMenu me={me} open={userOpen} setOpen={setUserOpen} />
      </div>

      <NotificationsDrawer open={notifOpen} onClose={() => setNotifOpen(false)} />
      {canSeePageInfo && pageInfo && (
        <PageInfoDrawer open={infoOpen} info={pageInfo} onClose={() => setInfoOpen(false)} />
      )}
    </header>
  );
}

/** Tema düğmesi: sistem → açık → koyu arasında döner. İkon geçerli tercihi gösterir. */
const THEME_ORDER: ThemePref[] = ['system', 'light', 'dark'];
const THEME_ICON = { system: Monitor, light: Sun, dark: Moon } as const;
function ThemeToggle() {
  const { t } = useTranslation('panel');
  const [pref, setPref] = useThemePref();
  const Icon = THEME_ICON[pref];
  const next = () => setPref(THEME_ORDER[(THEME_ORDER.indexOf(pref) + 1) % THEME_ORDER.length]);
  return (
    <button type="button" className="icon-btn" aria-label={t(`topbar.theme.${pref}`)} title={t(`topbar.theme.${pref}`)} onClick={next}>
      <Icon size={20} />
    </button>
  );
}

/** Kullanıcı menüsü: ad, yetki paketi, Etkinliğim, çıkış */
function UserMenu({ me, open, setOpen }: { me: Me; open: boolean; setOpen: (v: boolean) => void }) {
  const { t } = useTranslation('panel');
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const initials = me.name.split(' ').map((p) => p[0]).join('').slice(0, 2).toUpperCase();
  const [kodlar, setKodlar] = useState(false);
  // 2 ya da daha az kurtarma kodu kaldıysa menü uyarır
  const kalan = me.recoveryCodesLeft ?? null;
  const az = me.totpEnabled && kalan !== null && kalan <= 2;

  // Dışarı tıklayınca kapat
  useEffect(() => {
    if (!open) return;
    const fn = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', fn);
    return () => document.removeEventListener('mousedown', fn);
  }, [open, setOpen]);

  return (
    <div className="usermenu" ref={ref}>
      <RecoveryCodesDialog open={kodlar} left={kalan} onClose={() => setKodlar(false)} />
      <button type="button" className="usermenu__btn" aria-label={t('topbar.userMenu')} aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="avatar">{initials}</span>
        {az && <span className="usermenu__dot" aria-hidden="true" />}
        <ChevronDown size={16} />
      </button>
      {open && (
        <div className="popover" role="menu">
          <div className="popover__head">
            <strong>{me.name}</strong>
            {me.packageName && <span className="muted">{me.packageName}</span>}
          </div>
          {az && <p className="popover__warn small">{t('auth.recovery.low', { count: kalan })}</p>}
          <button type="button" role="menuitem" className="popover__item" onClick={() => { setOpen(false); navigate('/etkinligim'); }}>{t('topbar.myActivity')}</button>
          {!me.totpEnabled && (
            <button type="button" role="menuitem" className="popover__item" onClick={() => { setOpen(false); navigate('/iki-adim'); }}>{t('topbar.setupTotp')}</button>
          )}
          {me.totpEnabled && (
            <button type="button" role="menuitem" className="popover__item" onClick={() => { setOpen(false); setKodlar(true); }}>{t('auth.recovery.menu')}</button>
          )}
          <button
            type="button"
            role="menuitem"
            className="popover__item"
            onClick={async () => {
              setOpen(false);
              // Sunucu hatası olsa bile yerel önbellek boşaltılır: kullanıcı dışarıda kalsın.
              try {
                await authApi.logout();
              } finally {
                // Önce diğer sayfaların verisi silinir; 'me' silinmez çünkü silinen sorgu
                // yeniden çalışmaz ve ekran eski haliyle kalırdı. 'me' yeniden okunur,
                // 401 gelince App giriş ekranına döner.
                queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' });
                navigate('/');
                await queryClient.invalidateQueries({ queryKey: ['me'] });
              }
            }}
          >
            {t('topbar.logout')}
          </button>
        </div>
      )}
    </div>
  );
}
