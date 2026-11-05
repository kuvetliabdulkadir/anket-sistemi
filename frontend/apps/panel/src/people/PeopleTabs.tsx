// Kişiler ve Gruplar sayfasının sekmeleri: Kişiler · Gruplar · İçe aktarmalar (tasarım 7.6).
import { NavLink } from 'react-router';
import { useTranslation } from '@anket/i18n';

export function PeopleTabs() {
  const { t } = useTranslation('panel');
  const cls = ({ isActive }: { isActive: boolean }) => 'stabs__tab' + (isActive ? ' is-active' : '');
  return (
    <nav className="stabs" aria-label={t('people.tabsLabel')}>
      <NavLink to="/kisiler" end className={cls}>{t('people.tab.people')}</NavLink>
      <NavLink to="/kisiler/gruplar" className={cls}>{t('people.tab.groups')}</NavLink>
      <NavLink to="/kisiler/ice-aktarmalar" className={cls}>{t('people.tab.imports')}</NavLink>
    </nav>
  );
}
