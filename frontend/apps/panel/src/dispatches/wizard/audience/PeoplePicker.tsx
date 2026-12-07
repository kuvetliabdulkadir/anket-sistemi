// Kişi arama + çoklu seçim tablosu (Kişiler sekmesi). Ad veya sicil/cari koduyla aranır; 50'şer sonuç, "Daha fazla yükle" ile devamı.
// Telefon durumu sütunda görünür (ulaşılabilirlik için).
import { useEffect, useState } from 'react';
import { Check, Minus, Search } from 'lucide-react';
import { useTranslation } from '@anket/i18n';
import { Button } from '@anket/ui';
import { Note } from '../../../components/formBits';
import { usePeopleSearch } from '../../queries';

interface Props {
  selected: string[];
  onToggle: (id: string, name: string) => void;
  /** Listelenenlerin hepsini seç / bırak */
  onToggleMany: (people: { id: string; name: string }[], on: boolean) => void;
  /** Tek tek seçim sınırı doldu: seçili olmayanlar işaretlenemez */
  full: boolean;
  type?: string;
}

function Yes({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span className={ok ? 'ppick__yes' : 'ppick__no'} title={label}>
      {ok ? <Check size={14} aria-hidden="true" /> : <Minus size={14} aria-hidden="true" />}
      <span className="sr-only">{label}</span>
    </span>
  );
}

export function PeoplePicker({ selected, onToggle, onToggleMany, full, type }: Props) {
  const { t } = useTranslation('panel');
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const id = window.setTimeout(() => setQ(text.trim()), 300);
    return () => window.clearTimeout(id);
  }, [text]);
  const { data, isFetching, isError, refetch, hasNextPage, fetchNextPage, isFetchingNextPage } = usePeopleSearch(q, type);
  const items = data?.pages.flatMap((s) => s.items) ?? [];
  const total = data?.pages.at(-1)?.total ?? 0;
  const hepsiSecili = items.length > 0 && items.every((p) => selected.includes(p.id));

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
              <th scope="col" className="table__check">
                <input type="checkbox" aria-label={t('wizard.aud.selectAllShown')} title={t('wizard.aud.selectAllShown')}
                  disabled={items.length === 0 || (full && !hepsiSecili)} checked={hepsiSecili}
                  onChange={() => onToggleMany(items.map((p) => ({ id: p.id, name: p.name })), !hepsiSecili)} />
              </th>
              <th scope="col">{t('wizard.aud.colName')}</th>
              <th scope="col">{t('wizard.aud.colType')}</th>
              <th scope="col">{t('wizard.aud.colUnit')}</th>
              <th scope="col">{t('wizard.aud.colPhone')}</th>
            </tr>
          </thead>
          <tbody>
            {items.map((p) => (
              <tr key={p.id} className={selected.includes(p.id) ? 'is-selected' : undefined}>
                <td className="table__check">
                  <input type="checkbox" aria-label={t('wizard.aud.selectPerson', { name: p.name })} checked={selected.includes(p.id)}
                    disabled={full && !selected.includes(p.id)} onChange={() => onToggle(p.id, p.name)} />
                </td>
                <td>{p.name}</td>
                <td className="muted">{t(`wizard.type.${p.type}`)}</td>
                <td className="muted">{p.unit}</td>
                <td><Yes ok={p.hasPhone} label={t(p.hasPhone ? 'wizard.aud.hasPhone' : 'wizard.aud.noPhone')} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        {data && !isError && items.length === 0 && <p className="muted ppick__empty">{t('wizard.aud.noResult')}</p>}
      </div>
      {/* Bağlantı hatası boş sonuçla karışmasın: açık mesaj + Tekrar dene */}
      {isError && (
        <div className="ppick__foot">
          <Note tone="error">{t('wizard.aud.searchError')}</Note>
          <Button variant="secondary" onClick={() => refetch()}>{t('error.retry')}</Button>
        </div>
      )}
      {total > items.length && (
        <div className="ppick__foot">
          <span className="muted small">{t('wizard.aud.more', { shown: items.length.toLocaleString('tr-TR'), total: total.toLocaleString('tr-TR') })}</span>
          {hasNextPage && (
            <Button variant="secondary" disabled={isFetchingNextPage} onClick={() => fetchNextPage()}>{t('wizard.aud.loadMore')}</Button>
          )}
        </div>
      )}
    </div>
  );
}
