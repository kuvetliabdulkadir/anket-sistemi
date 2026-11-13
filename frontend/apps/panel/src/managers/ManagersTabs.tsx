// Yöneticiler ve Yetkiler sekmeleri: Yöneticiler · Bekleyen davetler (sayı rozeti) · Yetki paketleri (tasarım 7.8).
import { NavLink } from 'react-router';
import { useTranslation } from '@anket/i18n';
import { useManagers } from './queries';

export function ManagersTabs() {
  const { t } = useTranslation('admin');
  const pending = useManagers({}).data?.pendingCount ?? 0;
  const cls = ({ isActive }: { isActive: boolean }) => 'stabs__tab' + (isActive ? ' is-active' : '');
  return (
    <nav className="stabs" aria-label={t('mgr.tabsLabel')}>
      <NavLink to="/yoneticiler" end className={cls}>{t('mgr.tab.list')}</NavLink>
      <NavLink to="/yoneticiler/bekleyen" className={cls}>
        {t('mgr.tab.pending')}
        {pending > 0 && <span className="stabs__count" aria-label={t('mgr.pendingCount', { count: pending })}>{pending}</span>}
      </NavLink>
      <NavLink to="/yoneticiler/paketler" className={cls}>{t('mgr.tab.packages')}</NavLink>
    </nav>
  );
}
