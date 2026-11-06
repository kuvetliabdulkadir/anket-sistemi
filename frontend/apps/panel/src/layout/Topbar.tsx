// İnce üst bar (40px; portal kendi üst barını gösterdiği için logo yok).
// Solda: (telefonda) menü düğmesi + sayfa adı. Sağda: tanıtım rolü, bildirim zili, kullanıcı menüsü.
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Bell, ChevronDown, Menu, Monitor, Moon, Sun } from 'lucide-react';
import { authApi, demoApi, type DemoRole, type Me } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { useThemePref, type ThemePref } from '@anket/ui';
import { DEMO, getDemoRole, saveDemoRole } from '../demo';
import { findMenuItem } from '../menu';
import { NotificationsDrawer, useNotifications } from './NotificationsDrawer';

interface Props {
  me: Me;
  onOpenMenu?: () => void; // yalnız menüsü olan kullanıcıda
}

export function Topbar({ me, onOpenMenu }: Props) {
  const { t } = useTranslation('panel');
  const location = useLocation();
  const item = findMenuItem(location.pathname);
  const [notifOpen, setNotifOpen] = useState(false);
  const [userOpen, setUserOpen] = useState(false);
  const unread = useNotifications().data?.filter((n) => !n.read).length ?? 0;

  return (
    <header className="topbar">
      <div className="topbar__left">
        {onOpenMenu && (
          <button type="button" className="icon-btn topbar__menu" aria-label={t('menu.open')} onClick={onOpenMenu}>
            <Menu size={20} />
          </button>
        )}
        <span className="topbar__crumb">{item ? t(`menu.${item.key}`) : location.pathname === '/etkinligim' ? t('topbar.myActivity') : ''}</span>
      </div>

      <div className="topbar__right">
        {DEMO && <DemoRoleSwitcher />}
        <ThemeToggle />
        <button type="button" className="icon-btn topbar__bell" aria-label={t('topbar.notifications')} onClick={() => setNotifOpen(true)}>
          <Bell size={20} />
          {unread > 0 && <span className="topbar__dot">{unread}</span>}
        </button>
        <UserMenu me={me} open={userOpen} setOpen={setUserOpen} />
      </div>

      <NotificationsDrawer open={notifOpen} onClose={() => setNotifOpen(false)} />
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

  // Dışarı tıklayınca kapat
  useEffect(() => {
    if (!open) return;
    const fn = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', fn);
    return () => document.removeEventListener('mousedown', fn);
  }, [open, setOpen]);

  return (
    <div className="usermenu" ref={ref}>
      <button type="button" className="usermenu__btn" aria-label={t('topbar.userMenu')} aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="avatar">{initials}</span>
        <ChevronDown size={16} />
      </button>
      {open && (
        <div className="popover" role="menu">
          <div className="popover__head">
            <strong>{me.name}</strong>
            {me.packageName && <span className="muted">{me.packageName}</span>}
          </div>
          <button type="button" role="menuitem" className="popover__item" onClick={() => { setOpen(false); navigate('/etkinligim'); }}>{t('topbar.myActivity')}</button>
          <span className="popover__item is-static">{t('topbar.language')}</span>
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

/** Yalnız tanıtım: rol değiştirici. Rol değişince oturum bilgisi ve listeler yenilenir. */
function DemoRoleSwitcher() {
  const { t } = useTranslation('panel');
  const qc = useQueryClient();
  const [role, setRole] = useState<DemoRole>(getDemoRole());

  async function change(r: DemoRole) {
    setRole(r);
    saveDemoRole(r);
    await demoApi.setRole(r);
    await qc.invalidateQueries(); // tüm veriler yeni role göre yeniden çekilir
  }

  return (
    <label className="demo-role">
      <span className="demo-role__badge">{t('demoBadge', { ns: 'common' })}</span>
      <span className="sr-only">{t('demo.role')}</span>
      <select value={role} onChange={(e) => change(e.target.value as DemoRole)}>
        {(['admin', 'ik', 'birim', 'calisan'] as const).map((r) => (
          <option key={r} value={r}>{t(`demo.roles.${r}`)}</option>
        ))}
      </select>
    </label>
  );
}
