// Birimler ve Bayiler sayfasının sekmeleri: Birimler · İçe aktarmalar.
//
// Şerit yalnız `units.import` izni olana çizilir (UnitsPage/UnitImportsTab karar verir):
// izinsiz kullanıcıda tek sekme kalırdı ve aktarma geçmişi ucu 403 dönerdi.
import { NavLink } from 'react-router';
import { useTranslation } from '@anket/i18n';

export function UnitTabs() {
  const { t } = useTranslation('panel');
  const cls = ({ isActive }: { isActive: boolean }) => 'stabs__tab' + (isActive ? ' is-active' : '');
  return (
    <nav className="stabs" aria-label={t('units.tabsLabel')}>
      <NavLink to="/birimler" end className={cls}>{t('units.tab.units')}</NavLink>
      <NavLink to="/birimler/ice-aktarmalar" className={cls}>{t('units.tab.imports')}</NavLink>
    </nav>
  );
}
