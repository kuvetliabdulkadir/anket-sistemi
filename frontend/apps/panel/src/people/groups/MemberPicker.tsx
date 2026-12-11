// Statik grup üye seçici: arama (ad, sicil/cari, telefonun son 4 hanesi) + "Ekle"; seçilenler altta, "Çıkar" ile kaldırılır.
// Toplu üye eklemek için Kişiler listesinde satırları seçip "Gruba ekle" de kullanılabilir.
import { useState } from 'react';
import { Plus, Search, X } from 'lucide-react';
import type { GroupMember } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { useDebounced } from '../../hooks/useDebounced';
import { usePeople } from '../queries';

export function MemberPicker({ members, set }: { members: GroupMember[]; set: (m: GroupMember[]) => void }) {
  const { t } = useTranslation('panel');
  const f = (k: string, o?: Record<string, unknown>) => t(`people.grp.members.${k}`, o ?? {});
  const [q, setQ] = useState('');
  const term = useDebounced(q, 300);
  const { data } = usePeople({ q: term || undefined, page: 1 });
  const ids = new Set(members.map((m) => m.id));
  const found = (data?.items ?? []).filter((p) => !ids.has(p.id)).slice(0, 8);

  return (
    <div className="mpick">
      <label className="fbar__search">
        <Search size={16} aria-hidden="true" />
        <span className="sr-only">{f('search')}</span>
        <input className="ui-input" type="search" value={q} placeholder={f('searchPh')} onChange={(e) => setQ(e.target.value)} />
      </label>
      {term && (
        <ul className="mpick__list" aria-label={f('results')}>
          {found.length === 0 && <li className="muted small">{f('none')}</li>}
          {found.map((p) => (
            <li key={p.id}>
              <span>{p.firstName} {p.lastName} <span className="muted small">· {p.unitName}</span></span>
              <button type="button" className="icon-btn icon-btn--sm" aria-label={f('add', { name: `${p.firstName} ${p.lastName}` })}
                onClick={() => set([...members, { id: p.id, name: `${p.firstName} ${p.lastName}`, type: p.type, unit: p.unitName }])}>
                <Plus size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="muted small">{f('selected', { count: members.length })}</p>
      <ul className="mpick__chips">
        {members.map((m) => (
          <li key={m.id}>
            {m.name}
            <button type="button" className="icon-btn icon-btn--sm" aria-label={f('remove', { name: m.name })} onClick={() => set(members.filter((x) => x.id !== m.id))}>
              <X size={12} />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
