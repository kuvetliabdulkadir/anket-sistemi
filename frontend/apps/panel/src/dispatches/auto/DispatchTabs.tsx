// Gönderimler sayfasının iki sekmesi: Planlı gönderimler · Otomatik gönderimler (tasarım 7.4.4).
// Otomatik sekme yalnız "Otomatik gönderim yönet" VE "İsimli gönderim" yetkisi olana görünür (otomatikler her zaman isimli).
import { NavLink } from 'react-router';
import type { Me } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { can } from '../../auth';

export const canAutomate = (me: Me) => can(me, 'automation.manage') && can(me, 'dispatch.named');

export function DispatchTabs({ me }: { me: Me }) {
  const { t } = useTranslation('panel');
  if (!canAutomate(me)) return null;
  const cls = ({ isActive }: { isActive: boolean }) => 'stabs__tab' + (isActive ? ' is-active' : '');
  return (
    <nav className="stabs" aria-label={t('auto.tabsLabel')}>
      {can(me, 'dispatch.send') && <NavLink to="/gonderimler" end className={cls}>{t('auto.tabWaves')}</NavLink>}
      <NavLink to="/gonderimler/otomatik" className={cls}>{t('auto.tabRules')}</NavLink>
    </nav>
  );
}
