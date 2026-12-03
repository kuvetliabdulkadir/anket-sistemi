// Kişi kaynağı (tasarım 7.9-7, K10) ve Olay kaynağı (7.9-7b, K15) sekmeleri.
// İkisi de şirket sistemine bağlantı ister (S14): şimdilik "yakında" + ileride gelecek alanların listesi.
// Olay kaynağında bağlantı gelene kadar Excel ile işlem listesi yüklenebilir.
import { ComingSoon } from '@anket/ui';
import { useTranslation } from '@anket/i18n';
import { SettingsCard } from '../SettingsCard';
import { EventImport } from './EventImport';
import { EventTypes } from './EventTypes';

function Planned({ items }: { items: string[] }) {
  return <ul className="setplanned">{items.map((x) => <li key={x}>{x}</li>)}</ul>;
}

export function PeopleSourceTab() {
  const { t } = useTranslation('admin');
  return (
    <SettingsCard title={t('set.src.people')} desc={t('set.src.peopleDesc')}>
      <ComingSoon title={t('set.src.peopleSoon')} label={t('set.soon')} />
      <Planned items={t('set.src.peoplePlanned', { returnObjects: true }) as string[]} />
      <p className="muted small">{t('set.src.peopleNow')}</p>
    </SettingsCard>
  );
}

export function EventSourceTab() {
  const { t } = useTranslation('admin');
  return (
    <>
      <SettingsCard title={t('set.src.events')} desc={t('set.src.eventsDesc')}>
        <ComingSoon title={t('set.src.eventsSoon')} label={t('set.soon')} />
        <Planned items={t('set.src.eventsPlanned', { returnObjects: true }) as string[]} />
      </SettingsCard>
      <SettingsCard title={t('set.ev.title')} desc={t('set.ev.desc')}>
        <EventImport />
      </SettingsCard>
      <SettingsCard title={t('set.evt.title')} desc={t('set.evt.desc')}>
        <EventTypes />
      </SettingsCard>
    </>
  );
}
