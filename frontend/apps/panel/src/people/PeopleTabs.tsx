// Kişiler ve Gruplar sayfasının sekmeleri: Kişiler · Gruplar · İçe aktarmalar (tasarım 7.6).
//
// Her sekme kendi iznine bağlı: olmayan sekme çizilmez. Eskiden üçü de herkese görünüyordu,
// yani yalnız kişi yetkisi olan kullanıcı "İçe aktarmalar"a basınca geçmiş ucundan 403 alıyordu
// (Yapılacaklar 3.4). Tek sekme kalırsa şerit hiç basılmaz.
import { NavLink } from 'react-router';
import { useTranslation } from '@anket/i18n';
import { can, useMe } from '../auth';

export function PeopleTabs() {
  const { t } = useTranslation('panel');
  const { data: me } = useMe();
  const cls = ({ isActive }: { isActive: boolean }) => 'stabs__tab' + (isActive ? ' is-active' : '');
  const tabs = [
    { to: '/kisiler', end: true, label: t('people.tab.people'), show: can(me, 'people.manage') },
    // Grup listesi ve detayı okumak izin istemiyor (backend'de yalnız yazma groups.manage ister),
    // bu yüzden sekme rehbere girebilen herkese açık; düzenleme GroupDrawer'da canEdit ile kapanır
    { to: '/kisiler/gruplar', end: false, label: t('people.tab.groups'), show: can(me, ['people.manage', 'groups.manage']) },
    { to: '/kisiler/ice-aktarmalar', end: false, label: t('people.tab.imports'), show: can(me, 'people.import') },
  ].filter((x) => x.show);

  // Tek sekme kalınca şerit çizilmez ama başlıkla içerik arasındaki boşluk yine gerekir
  // (şeridin kendi dış boşluğu yoktu, "Grup oluştur" düğmesi tabloya bitişik kalıyordu).
  if (tabs.length < 2) return <div className="stabs-gap" aria-hidden="true" />;
  return (
    <nav className="stabs" aria-label={t('people.tabsLabel')}>
      {tabs.map((x) => <NavLink key={x.to} to={x.to} end={x.end} className={cls}>{x.label}</NavLink>)}
    </nav>
  );
}
