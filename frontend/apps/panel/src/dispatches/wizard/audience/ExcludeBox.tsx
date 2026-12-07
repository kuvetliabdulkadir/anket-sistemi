// Hariç tut: seçilen kitleden çıkarılacak kişi ve gruplar (çip olarak listelenir, × ile geri alınır).
import { Select } from '../../../components/Select';
import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { AudienceScope, AudienceSpec } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { usePeopleSearch } from '../../queries';

interface Props {
  spec: AudienceSpec;
  scope: AudienceScope;
  names: Record<string, string>; // kişi kimliği → ad (seçilirken öğrenilir)
  onChange: (patch: Partial<AudienceSpec>, learned?: Record<string, string>) => void;
}

export function ExcludeBox({ spec, scope, names, onChange }: Props) {
  const { t } = useTranslation('panel');
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const id = window.setTimeout(() => setQ(text.trim()), 300);
    return () => window.clearTimeout(id);
  }, [text]);
  const { data } = usePeopleSearch(q);
  const results = q.length >= 2 ? (data?.pages[0]?.items ?? []).filter((p) => !spec.excludePeople.includes(p.id)).slice(0, 6) : [];

  const chip = (label: string, onRemove: () => void, key: string) => (
    <li key={key} className="wz-chip">
      {label}
      <button type="button" className="wz-chip__x" aria-label={t('wizard.aud.removeExclude', { name: label })} onClick={onRemove}>
        <X size={12} aria-hidden="true" />
      </button>
    </li>
  );

  return (
    <div className="wz-exclude">
      <h3 className="wz-sub">{t('wizard.aud.exclude')}</h3>
      <div className="wz-exclude__row">
        <div className="wz-exclude__search">
          <input
            className="ui-input"
            type="search"
            value={text}
            maxLength={60}
            aria-label={t('wizard.aud.excludePerson')}
            placeholder={t('wizard.aud.excludePerson')}
            onChange={(e) => setText(e.target.value)}
          />
          {results.length > 0 && (
            <ul className="wz-exclude__results">
              {results.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onChange({ excludePeople: [...spec.excludePeople, p.id] }, { [p.id]: p.name });
                      setText('');
                    }}
                  >
                    {p.name} <span className="muted">· {p.unit}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <Select
          className="ui-input wz-exclude__group"
          aria-label={t('wizard.aud.excludeGroup')}
          value=""
          onChange={(e) => e.target.value && onChange({ excludeGroups: [...spec.excludeGroups, e.target.value] })}
        >
          <option value="">{t('wizard.aud.excludeGroup')}</option>
          {scope.groups.filter((g) => !spec.excludeGroups.includes(g.id)).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </Select>
      </div>
      {(spec.excludePeople.length > 0 || spec.excludeGroups.length > 0) && (
        <ul className="wz-chips">
          {spec.excludeGroups.map((id) =>
            chip(t('wizard.aud.groupChip', { name: scope.groups.find((g) => g.id === id)?.name ?? id }), () => onChange({ excludeGroups: spec.excludeGroups.filter((x) => x !== id) }), id),
          )}
          {spec.excludePeople.map((id) => chip(names[id] ?? id, () => onChange({ excludePeople: spec.excludePeople.filter((x) => x !== id) }), id))}
        </ul>
      )}
    </div>
  );
}
