// Adım 2 — Hedef kitle: Kişiler · Gruplar · Birimler · Bayiler · Herkes sekmeleri, kişi türü süzgeci, hariç tutma.
// Yalnız yöneticinin gönderim kapsamındaki birim/kişiler listelenir (K2). Sonuç özet panelinde canlı hesaplanır.
import { useState } from 'react';
import { Check, Users } from 'lucide-react';
import type { AudienceScope, AudienceSpec } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { EmptyState, Skeleton, Switch } from '@anket/ui';
import { Note, RadioCard } from '../../components/formBits';
import { SelectedList } from '../../components/SelectedList';
import { usePersonRoles } from '../../hooks/usePersonRoles';
import { ExcludeBox } from './audience/ExcludeBox';
import { PeoplePicker } from './audience/PeoplePicker';
import { UnitTree } from './audience/UnitTree';
import type { WizardState } from './state';

const TABS = ['people', 'groups', 'units', 'dealers', 'everyone'] as const;
type Tab = (typeof TABS)[number];

interface Props {
  s: WizardState;
  scope?: AudienceScope;
  error?: string;
  isAdmin?: boolean;
  onChange: (next: WizardState) => void;
}

const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

// Tek tek kişi seçimi sınırı (sunucu DTO'su da 5000); grup ve birim seçimi bu sınıra tabi değil
const KISI_SINIRI = 5000;
const UYARI_ESIGI = 4500;
const sayi = (n: number) => n.toLocaleString('tr-TR');

export function StepAudience({ s, scope, error, isAdmin, onChange }: Props) {
  const { t } = useTranslation('panel');
  // Tek tek kişi seçimi öne çıksın diye ilk açılışta Kişiler sekmesi gelir
  const [tab, setTab] = useState<Tab>('people');
  // Toplu seçim sınırı aşacaksa hiçbiri eklenmez, kullanıcıya bu not gösterilir (sessiz kısmi seçim yok)
  const [topluNot, setTopluNot] = useState<string | null>(null);
  const a = s.audience;
  const dolu = a.people.length >= KISI_SINIRI;
  // Rol çipleri kurumun kataloğundan; pasif rol yalnız zaten seçiliyse görünür.
  const { roles } = usePersonRoles();
  const chipRoles = roles.filter((r) => r.status === 'active' || a.types.includes(r.code));
  const set = (patch: Partial<AudienceSpec>, names?: Record<string, string>) =>
    onChange({ ...s, audience: { ...a, ...patch }, names: names ? { ...s.names, ...names } : s.names });

  if (!scope) return <section className="st-card"><Skeleton height={320} /></section>;
  // Kapsamda kimse yoksa Devam'a basılınca da neden ilerlenmediği görünsün; yönetici "Admin ile görüşün" yerine ne yapacağını duyar
  if (scope.total === 0) {
    return (
      <section className="st-card">
        <EmptyState icon={Users} title={t(isAdmin ? 'wizard.aud.scopeEmptyAdmin' : 'wizard.aud.scopeEmpty')} />
        {error && <p className="form-error" role="alert">{t(`wizard.err.${error}`)}</p>}
      </section>
    );
  }

  const count: Record<Tab, number> = {
    people: a.people.length, groups: a.groups.length, units: a.units.length, dealers: a.dealers.length, everyone: a.everyone ? 1 : 0,
  };

  return (
    <section className="st-card" aria-labelledby="wz-h2">
      <h2 id="wz-h2" className="st-card__title">{t('wizard.step.audience')}</h2>

      <div className="wz-types" role="group" aria-label={t('wizard.aud.typeFilter')}>
        <span className="muted small">{t('wizard.aud.typeFilter')}</span>
        {chipRoles.map((r) => (
          <label key={r.code} className="wz-typechip">
            <input type="checkbox" checked={a.types.includes(r.code)} onChange={() => set({ types: toggle(a.types, r.code) })} />
            {r.name} <span className="muted">{scope.byType[r.code] ?? 0}</span>
          </label>
        ))}
        {a.types.length === 0 && <span className="muted small">{t('wizard.aud.allTypes')}</span>}
      </div>

      <div className="stabs" role="tablist" aria-label={t('wizard.aud.tabsLabel')}>
        {TABS.map((k) => (
          <button key={k} type="button" role="tab" id={`wz-tab-${k}`} aria-selected={tab === k} aria-controls="wz-tabpanel"
            className={'stabs__tab' + (tab === k ? ' is-active' : '')} onClick={() => setTab(k)}>
            {t(`wizard.aud.tab.${k}`)}
            {count[k] > 0 && <span className="stabs__count">{k === 'everyone' ? <Check size={12} aria-label={t('wizard.aud.selected')} /> : count[k]}</span>}
          </button>
        ))}
      </div>

      <div id="wz-tabpanel" role="tabpanel" aria-labelledby={`wz-tab-${tab}`} className="wz-tabpanel">
        {tab === 'people' && (
          <div className="wz-people">
            <p className={'wz-limit' + (a.people.length >= UYARI_ESIGI ? ' is-warn' : '')} aria-live="polite">
              {t('wizard.aud.limitCounter', { count: sayi(a.people.length), max: sayi(KISI_SINIRI) })}
            </p>
            {dolu ? (
              <Note tone="warn">{t('wizard.aud.limitFull')}</Note>
            ) : a.people.length >= UYARI_ESIGI ? (
              <Note tone="warn">{t('wizard.aud.limitNear', { max: sayi(KISI_SINIRI) })}</Note>
            ) : null}
            {topluNot && <Note tone="warn">{topluNot}</Note>}
            <SelectedList
              title={t('wizard.aud.pickedTitle', { count: a.people.length })}
              items={a.people.map((id) => ({ id, name: s.names[id] ?? id }))}
              emptyText={t('wizard.aud.pickedEmpty')}
              removeLabel={(name) => t('wizard.aud.pickedRemove', { name })}
              onRemove={(id) => { setTopluNot(null); set({ people: a.people.filter((x) => x !== id) }); }}
            />
            {a.people.length > 1 && (
              <button type="button" className="link-btn small" onClick={() => { setTopluNot(null); set({ people: [] }); }}>{t('wizard.aud.pickedClear')}</button>
            )}
            <PeoplePicker selected={a.people} full={dolu} type={a.types.length === 1 ? a.types[0] : undefined}
              onToggle={(id, name) => {
                // Sınırda yalnız çıkarma yapılır (kutu da kapalıdır; çift güvence)
                if (dolu && !a.people.includes(id)) return;
                setTopluNot(null);
                set({ people: toggle(a.people, id) }, { [id]: name });
              }}
              onToggleMany={(list, on) => {
                const ids = list.map((p) => p.id);
                if (on) {
                  const yeni = ids.filter((id) => !a.people.includes(id));
                  if (a.people.length + yeni.length > KISI_SINIRI) {
                    setTopluNot(t('wizard.aud.bulkTooMany', {
                      count: sayi(yeni.length), max: sayi(KISI_SINIRI), left: sayi(KISI_SINIRI - a.people.length),
                    }));
                    return;
                  }
                }
                setTopluNot(null);
                const people = on ? [...new Set([...a.people, ...ids])] : a.people.filter((x) => !ids.includes(x));
                set({ people }, Object.fromEntries(list.map((p) => [p.id, p.name])));
              }} />
          </div>
        )}
        {tab === 'groups' && (
          <ul className="wz-checklist">
            {scope.groups.map((g) => (
              <li key={g.id}>
                <label className="utree__row">
                  <input type="checkbox" checked={a.groups.includes(g.id)} onChange={() => set({ groups: toggle(a.groups, g.id) })} />
                  <span className="utree__name">{g.name}</span>
                  <span className="muted small">{t(`wizard.aud.groupKind.${g.kind}`)}</span>
                  <span className="utree__count">{t('wizard.aud.members', { count: g.members })}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
        {tab === 'units' && (
          <>
            <Switch checked={a.withChildren} onChange={(v) => set({ withChildren: v })} label={t('wizard.aud.withChildren')} />
            <UnitTree units={scope.units.filter((u) => u.kind === 'org')} selected={a.units} cascade={a.withChildren}
              label={t('wizard.aud.tab.units')} onToggle={(id) => set({ units: toggle(a.units, id) })} />
          </>
        )}
        {tab === 'dealers' && (
          <>
            <div className="radio-cards" role="radiogroup" aria-label={t('wizard.aud.dealerMode')}>
              <RadioCard checked={a.dealerMode === 'customers'} onSelect={() => set({ dealerMode: 'customers' })} title={t('wizard.aud.dealerCustomers')} />
              <RadioCard checked={a.dealerMode === 'employees'} onSelect={() => set({ dealerMode: 'employees' })} title={t('wizard.aud.dealerEmployees')} />
            </div>
            <UnitTree units={scope.units.filter((u) => u.kind !== 'org')} selected={a.dealers} cascade
              label={t('wizard.aud.tab.dealers')} onToggle={(id) => set({ dealers: toggle(a.dealers, id) })} />
          </>
        )}
        {tab === 'everyone' && (
          <label className="utree__row wz-everyone">
            <input type="checkbox" checked={a.everyone} onChange={(e) => set({ everyone: e.target.checked })} />
            <span className="utree__name">{t('wizard.aud.everyone', { count: scope.total })}</span>
          </label>
        )}
      </div>

      {error && <p className="form-error" role="alert">{t(`wizard.err.${error}`)}</p>}

      <ExcludeBox spec={a} scope={scope} names={s.names} onChange={set} />
    </section>
  );
}
