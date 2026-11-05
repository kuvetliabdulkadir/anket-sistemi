// Sol menü: yetkiye göre öğeler, grup başlıkları (Rehber, Yönetim), daraltma.
// Telefonda çekmece olarak açılır.
import { NavLink } from 'react-router';
import { ChevronsLeft, ChevronsRight } from 'lucide-react';
import type { Me } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { MENU } from '../menu';

interface Props {
  me: Me;
  collapsed: boolean;
  onToggle: () => void;
  onNavigate?: () => void; // telefonda: tıklayınca çekmece kapansın
}

export function Sidebar({ me, collapsed, onToggle, onNavigate }: Props) {
  const { t } = useTranslation('panel');
  const items = MENU.filter((m) => m.visible(me));
  let lastGroup: string | undefined;

  return (
    <nav className={'sidebar' + (collapsed ? ' is-collapsed' : '')} aria-label="Ana menü">
      <div className="sidebar__items">
        {items.map((item, index) => {
          // Grup değişince başlık yaz ("Bana Özel", "Çalışma Alanı", "Rehber", "Yönetim")
          const header = item.group && item.group !== lastGroup ? item.group : null;
          lastGroup = item.group;
          return (
            <div key={item.key}>
              {header && !collapsed && <p className="sidebar__group">{t(`menu.${header}`)}</p>}
              {/* Daraltılmışken ayraç; en üstteki ilk öğede gereksiz çizgi olmasın */}
              {header && collapsed && index > 0 && <hr className="sidebar__sep" />}
              <NavLink
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) => 'nav-item' + (isActive ? ' is-active' : '')}
                title={collapsed ? t(`menu.${item.key}`) : undefined}
                onClick={onNavigate}
              >
                <item.icon size={20} />
                {!collapsed && <span className="nav-item__label">{t(`menu.${item.key}`)}</span>}
                {/* Bekleyen anket sayısı rozeti */}
                {item.key === 'pending' && me.pendingCount > 0 && (
                  <span className="nav-item__count">{me.pendingCount}</span>
                )}
              </NavLink>
            </div>
          );
        })}
      </div>
      <button type="button" className="nav-item sidebar__toggle" onClick={onToggle} aria-label={collapsed ? t('menu.expand') : t('menu.collapse')}>
        {collapsed ? <ChevronsRight size={20} /> : <ChevronsLeft size={20} />}
        {!collapsed && <span className="nav-item__label">{t('menu.collapse')}</span>}
      </button>
    </nav>
  );
}
