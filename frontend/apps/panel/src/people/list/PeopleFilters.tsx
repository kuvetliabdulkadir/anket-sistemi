// Kişiler süzgeç çubuğu: arama (ad, sicil/cari kod, telefonun son 4 hanesi), tür, birim/bayi, kaynak, durum, telefon, portal.
import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import type { PeopleQuery, PersonSource, PersonType, UnitNode } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button } from '@anket/ui';
import { UnitSelect } from '../../components/UnitSelect';
import { useDebounced } from '../../hooks/useDebounced';
import type { PeopleParams } from './usePeopleParams';

const TYPES: PersonType[] = ['employee', 'customer', 'stakeholder'];
const SOURCES: PersonSource[] = ['manual', 'excel', 'integration', 'portal'];

export function PeopleFilters({ p, units }: { p: PeopleParams; units: UnitNode[] }) {
  const { t } = useTranslation('panel');
  const f = (k: string) => t(`people.filter.${k}`);
  const [q, setQ] = useState(p.query.q ?? '');
  const term = useDebounced(q, 300);
  useEffect(() => {
    if ((term || undefined) !== p.query.q) p.set('q', term || undefined);
  }, [term]);

  return (
    <div className="fbar" role="search" aria-label={f('label')}>
      <label className="fbar__search">
        <Search size={16} aria-hidden="true" />
        <span className="sr-only">{f('search')}</span>
        <input className="ui-input" type="search" value={q} placeholder={f('searchPh')} onChange={(e) => setQ(e.target.value)} />
      </label>
      <select className="ui-input fbar__select" aria-label={f('type')} value={p.query.type ?? ''} onChange={(e) => p.setType(e.target.value as PersonType | '')}>
        <option value="">{f('typeAll')}</option>
        {TYPES.map((x) => <option key={x} value={x}>{t(`people.type.${x}`)}</option>)}
      </select>
      <UnitSelect units={units} className="fbar__select" aria-label={f('unit')} value={p.query.unitId ?? ''} empty={f('unitAll')} onChange={(v) => p.set('birim', v || undefined)} />
      <select className="ui-input fbar__select" aria-label={f('source')} value={p.query.source ?? ''} onChange={(e) => p.set('kaynak', e.target.value || undefined)}>
        <option value="">{f('sourceAll')}</option>
        {SOURCES.map((x) => <option key={x} value={x}>{t(`people.source.${x}`)}</option>)}
      </select>
      <select className="ui-input fbar__select" aria-label={f('status')} value={p.query.status} onChange={(e) => p.setStatus(e.target.value as NonNullable<PeopleQuery['status']>)}>
        <option value="active">{f('active')}</option>
        <option value="inactive">{f('inactive')}</option>
        <option value="all">{f('statusAll')}</option>
      </select>
      <select className="ui-input fbar__select" aria-label={f('phone')} value={p.query.phone ?? ''} onChange={(e) => p.set('telefon', e.target.value || undefined)}>
        <option value="">{f('phoneAll')}</option>
        <option value="yes">{f('phoneYes')}</option>
        <option value="no">{f('phoneNo')}</option>
      </select>
      <select className="ui-input fbar__select" aria-label={f('portal')} value={p.query.portal ?? ''} onChange={(e) => p.set('portal', e.target.value || undefined)}>
        <option value="">{f('portalAll')}</option>
        <option value="yes">{f('portalYes')}</option>
        <option value="no">{f('portalNo')}</option>
      </select>
      {p.filtered && <Button variant="ghost" size="sm" onClick={() => { setQ(''); p.clear(); }}>{t('surveys.clearFilters')}</Button>}
    </div>
  );
}
