// Kişiler süzgeç çubuğu: arama (ad, sicil/cari kod, telefonun son 4 hanesi), tür, birim, kaynak, durum, telefon, panel hesabı.
import { Select } from '../../components/Select';
import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import type { PeopleQuery, PersonSource, UnitNode } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button } from '@anket/ui';
import { UnitSelect } from '../../components/UnitSelect';
import { useDebounced } from '../../hooks/useDebounced';
import { usePersonRoles } from '../../hooks/usePersonRoles';
import type { PeopleParams } from './usePeopleParams';

const SOURCES: PersonSource[] = ['manual', 'excel', 'integration'];

export function PeopleFilters({ p, units }: { p: PeopleParams; units: UnitNode[] }) {
  const { t } = useTranslation('panel');
  const f = (k: string) => t(`people.filter.${k}`);
  const { roles } = usePersonRoles();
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
      {/* Rol süzgeci: kişi SEÇİLEN ROLÜ taşıyorsa listeye girer (birincil olması gerekmez).
          Pasif rol de listede: o rolü taşıyan kişiler hâlâ aranabilmeli. */}
      <Select className="ui-input fbar__select" aria-label={f('role')} value={p.rol ?? ''} onChange={(e) => p.setRole(e.target.value)}>
        <option value="">{f('roleAll')}</option>
        {roles.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}
      </Select>
      <UnitSelect units={units} className="fbar__select" aria-label={f('unit')} value={p.query.unitId ?? ''} empty={f('unitAll')} onChange={(v) => p.set('birim', v || undefined)} />
      <Select className="ui-input fbar__select" aria-label={f('source')} value={p.query.source ?? ''} onChange={(e) => p.set('kaynak', e.target.value || undefined)}>
        <option value="">{f('sourceAll')}</option>
        {SOURCES.map((x) => <option key={x} value={x}>{t(`people.source.${x}`)}</option>)}
      </Select>
      <Select className="ui-input fbar__select" aria-label={f('status')} value={p.query.status} onChange={(e) => p.setStatus(e.target.value as NonNullable<PeopleQuery['status']>)}>
        <option value="active">{f('active')}</option>
        <option value="inactive">{f('inactive')}</option>
        <option value="all">{f('statusAll')}</option>
      </Select>
      <Select className="ui-input fbar__select" aria-label={f('phone')} value={p.query.phone ?? ''} onChange={(e) => p.set('telefon', e.target.value || undefined)}>
        <option value="">{f('phoneAll')}</option>
        <option value="yes">{f('phoneYes')}</option>
        <option value="no">{f('phoneNo')}</option>
      </Select>
      {p.filtered && <Button variant="ghost" size="sm" onClick={() => { setQ(''); p.clear(); }}>{t('surveys.clearFilters')}</Button>}
    </div>
  );
}
