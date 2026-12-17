import { EventOverviewCard } from './EventOverviewCard';
// Kişi kaynağı (tasarım 7.9-7, K10) ve Olay kaynağı (7.9-7b, K15) sekmeleri.
// Kişi kaynağı: şirket sisteminden kişi/birim senkronu. Olay kaynağı: gelen olayların durumu + Excel ile işlem listesi.
import { useTranslation } from '@anket/i18n';
import { SettingsCard } from '../SettingsCard';
import { AutoActions } from './AutoActions';
import { ApiKeys } from './ApiKeys';
import { ActionRules } from './ActionRules';
import { EventFields } from './EventFields';
import { PortalSettings } from './PortalSettings';
import { EventImport } from './EventImport';
import { EventSourceStatus } from './EventSourceStatus';
import { EventTypes } from './EventTypes';
import { PeopleSourceCard } from './PeopleSource';

export function PeopleSourceTab() {
  const { t } = useTranslation('admin');
  return (
    <>
      <PeopleSourceCard />
      <p className="muted small">{t('set.src.peopleNow')}</p>
    </>
  );
}

export function EventSourceTab() {
  const { t } = useTranslation('admin');
  return (
    <>
      <EventOverviewCard />
      <SettingsCard title={t('set.ev.title')} desc={t('set.ev.desc')}>
        <EventImport />
      </SettingsCard>
    </>
  );
}

export function IntegrationsTab() {
  const { t } = useTranslation('admin');
  return (
    <>
      <EventSourceStatus />
      <SettingsCard title={t('set.evt.title')} desc={t('set.evt.desc')}>
        <EventTypes />
      </SettingsCard>
      <SettingsCard title={t('set.fld.title')} desc={t('set.fld.desc')}>
        <EventFields />
      </SettingsCard>
      <SettingsCard title={t('set.aut.title')} desc={t('set.aut.desc')}>
        <AutoActions />
      </SettingsCard>
      <SettingsCard title={t('set.arl.title')} desc={t('set.arl.desc')}>
        <ActionRules />
      </SettingsCard>
      <SettingsCard title={t('set.apk.title')} desc={t('set.apk.desc')}>
        <ApiKeys />
      </SettingsCard>
      <SettingsCard title={t('set.prt.title')} desc={t('set.prt.desc')}>
        <PortalSettings />
      </SettingsCard>
    </>
  );
}
