import { EventOverviewCard } from './EventOverviewCard';
import { useState, type ReactNode } from 'react';
import { ChevronDown, FileUp, type LucideIcon } from 'lucide-react';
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


function Section({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: ReactNode }) {
  // İlk açılışta veriyi getir, kapanınca form taslağını koru.
  const [visited, setVisited] = useState(false);
  return (
    <details className="ev-section" onToggle={(e) => { if (e.currentTarget.open) setVisited(true); }}>
      <summary><Icon size={18} />{title}<ChevronDown size={16} /></summary>
      {visited && <div className="pform">{children}</div>}
    </details>
  );
}

export function EventSourceTab() {
  const { t } = useTranslation('admin');
  return (
    <>
      <EventOverviewCard />
      <Section icon={FileUp} title={t('set.ev.title')}>
        <p className="muted small">{t('set.ev.desc')}</p>
        <EventImport />
      </Section>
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
