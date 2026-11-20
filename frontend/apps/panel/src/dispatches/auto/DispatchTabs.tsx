// Gönderimler sayfasının sekmeleri: Planlı · Tekrarlayan (Faz 6) · Otomatik (tasarım 7.4.4).
// Otomatik sekme yalnız "Otomatik gönderim yönet" VE "İsimli gönderim" yetkisi olana görünür (otomatikler her zaman isimli).
import { NavLink } from 'react-router';
import type { Me } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { can } from '../../auth';

export const canAutomate = (me: Me) => can(me, 'automation.manage') && can(me, 'dispatch.named');

export function DispatchTabs({ me }: { me: Me }) {
  const { t } = useTranslation('panel');
  const send = can(me, 'dispatch.send');
  const auto = canAutomate(me);
  // Tek sekme kalıyorsa sekme çubuğu gösterilmez
  if (Number(send) * 2 + Number(auto) < 2) return null;
  const cls = ({ isActive }: { isActive: boolean }) => 'stabs__tab' + (isActive ? ' is-active' : '');
  return (
    <nav className="stabs" aria-label={t('auto.tabsLabel')}>
      {send && <NavLink to="/gonderimler" end className={cls}>{t('auto.tabWaves')}</NavLink>}
      {/* Faz 6: tekrarlayan gönderimler (sihirbazda "Tekrarla") */}
      {send && <NavLink to="/gonderimler/tekrarlayan" className={cls}>{t('rec.tab')}</NavLink>}
      {auto && <NavLink to="/gonderimler/otomatik" className={cls}>{t('auto.tabRules')}</NavLink>}
    </nav>
  );
}
