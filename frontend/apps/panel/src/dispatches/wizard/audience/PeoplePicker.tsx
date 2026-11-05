// Kişi arama + çoklu seçim tablosu (Kişiler sekmesi). Ad veya sicil/cari koduyla aranır; en fazla 50 sonuç.
// Telefon ve portal hesabı durumu sütunlarda görünür (ulaşılabilirlik için).
import { useEffect, useState } from 'react';
import { Check, Minus, Search } from 'lucide-react';
import type { PersonType } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { usePeopleSearch } from '../../queries';

interface Props {
  selected: string[];
  onToggle: (id: string, name: string) => void;
  type?: PersonType;
}

function Yes({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span className={ok ? 'ppick__yes' : 'ppick__no'} title={label}>
      {ok ? <Check size={14} aria-hidden="true" /> : <Minus size={14} aria-hidden="true" />}
      <span className="sr-only">{label}</span>
    </span>
  );
}

export function PeoplePicker({ selected, onToggle, type }: Props) {
  const { t } = useTranslation('panel');
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const id = window.setTimeout(() => setQ(text.trim()), 300);
    return () => window.clearTimeout(id);
  }, [text]);
  const { data, isFetching } = usePeopleSearch(q, type);
  const items = data?.items ?? [];

  return (
    <div className="ppick">
      <label className="fbar__search tsearch">
        <Search size={16} aria-hidden="true" />
        <span className="sr-only">{t('wizard.aud.search')}</span>
        <input className="ui-input" type="search" value={text} maxLength={60} placeholder={t('wizard.aud.searchPlaceholder')} onChange={(e) => setText(e.target.value)} />
      </label>
      <div className="ppick__table" aria-busy={isFetching}>
        <table className="table table--compact">
          <thead>
            <tr>
              <th scope="col"><span className="sr-only">{t('wizard.aud.select')}</span></th>
              <th scope="col">{t('wizard.aud.colName')}</th>
              <th scope="col">{t('wizard.aud.colType')}</th>
              <th scope="col">{t('wizard.aud.colUnit')}</th>
              <th scope="col">{t('wizard.aud.colPhone')}</th>
              <th scope="col">{t('wizard.aud.colPortal')}</th>
            </tr>
          </thead>
          <tbody>
            {items.map((p) => (
              <tr key={p.id} className={selected.includes(p.id) ? 'is-selected' : undefined}>
                <td className="table__check">
                  <input type="checkbox" aria-label={t('wizard.aud.selectPerson', { name: p.name })} checked={selected.includes(p.id)} onChange={() => onToggle(p.id, p.name)} />
                </td>
                <td>{p.name}</td>
                <td className="muted">{t(`wizard.type.${p.type}`)}</td>
                <td className="muted">{p.unit}</td>
                <td><Yes ok={p.hasPhone} label={t(p.hasPhone ? 'wizard.aud.hasPhone' : 'wizard.aud.noPhone')} /></td>
                <td><Yes ok={p.hasPortal} label={t(p.hasPortal ? 'wizard.aud.hasPortal' : 'wizard.aud.noPortal')} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        {data && items.length === 0 && <p className="muted ppick__empty">{t('wizard.aud.noResult')}</p>}
      </div>
      {data && data.total > items.length && <p className="muted small">{t('wizard.aud.more', { shown: items.length, total: data.total })}</p>}
    </div>
  );
}
