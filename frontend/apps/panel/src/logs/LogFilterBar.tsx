// Log süzgeç çubuğu: dönem (özelde iki tarih), kullanıcı (yalnız admin), işlem türü, sonuç, nesne araması, "Hassas işlemler" hızlı süzgeci.
// Her değişiklik adrese yazılır ve sayfa 1'e döner.
import { Select } from '../components/Select';
import { useEffect, useState } from 'react';
import { Lock, Search } from 'lucide-react';
import { AUDIT_CATEGORIES } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button } from '@anket/ui';
import { SearchSelect } from '../components/SearchSelect';
import { useDebounced } from '../hooks/useDebounced';
import { PERIODS, type LogFilters } from './logFilters';

interface Props {
  f: LogFilters;
  mine: boolean;
  users: { id: string; name: string }[];
  set: (patch: Record<string, string | undefined>) => void;
  clear: () => void;
}

export function LogFilterBar({ f, mine, users, set, clear }: Props) {
  const { t } = useTranslation('admin');
  const l = (k: string) => t(`log.filter.${k}`);
  const [q, setQ] = useState(f.query.q ?? '');
  const term = useDebounced(q, 300);
  useEffect(() => { if ((term || undefined) !== f.query.q) set({ q: term || undefined }); }, [term]);
  // "Temizle" adresi sıfırlayınca arama kutusu da boşalsın
  useEffect(() => { if (!f.query.q) setQ(''); }, [f.query.q]);
  const sensitive = f.query.category === 'sensitive';

  return (
    <div className="fbar logbar" role="search" aria-label={l('label')}>
      <label className="fbar__search">
        <Search size={16} aria-hidden="true" />
        <span className="sr-only">{l('search')}</span>
        <input className="ui-input" type="search" value={q} placeholder={l('searchPh')} onChange={(e) => setQ(e.target.value)} />
      </label>
      <Select className="ui-input fbar__select" aria-label={l('period')} value={f.period}
        onChange={(e) => set(e.target.value === 'ozel' ? { donem: 'ozel', bas: f.from, bit: f.to } : { donem: e.target.value === '7' ? undefined : e.target.value, bas: undefined, bit: undefined })}>
        {PERIODS.map((p) => <option key={p} value={p}>{l(p === 'ozel' ? 'custom' : `p${p}`)}</option>)}
      </Select>
      {f.period === 'ozel' && (
        <span className="logbar__range">
          <input className="ui-input" type="date" aria-label={l('from')} value={f.from} max={f.to} onChange={(e) => e.target.value && set({ bas: e.target.value })} />
          <span aria-hidden="true">–</span>
          <input className="ui-input" type="date" aria-label={l('to')} value={f.to} min={f.from} onChange={(e) => e.target.value && set({ bit: e.target.value })} />
        </span>
      )}
      {!mine && (
        <SearchSelect className="fbar__select" aria-label={l('user')} value={f.query.userId ?? ''} emptyLabel={l('userAll')}
          noMatch={t('mgr.gen.parentNoMatch')} options={users.map((u) => ({ value: u.id, label: u.name }))}
          onChange={(v) => set({ kullanici: v || undefined })} />
      )}
      <Select className="ui-input fbar__select" aria-label={l('category')} value={f.query.category ?? ''} onChange={(e) => set({ tur: e.target.value || undefined })}>
        <option value="">{l('categoryAll')}</option>
        {AUDIT_CATEGORIES.map((c) => <option key={c} value={c}>{t(`audit.category.${c}`)}</option>)}
      </Select>
      <Select className="ui-input fbar__select" aria-label={l('result')} value={f.query.result ?? ''} onChange={(e) => set({ sonuc: e.target.value || undefined })}>
        <option value="">{l('resultAll')}</option>
        <option value="ok">{t('log.result.ok')}</option>
        <option value="denied">{t('log.result.denied')}</option>
      </Select>
      <button type="button" className={'logbar__chip' + (sensitive ? ' is-on' : '')} aria-pressed={sensitive} onClick={() => set({ tur: sensitive ? undefined : 'sensitive' })}>
        <Lock size={14} aria-hidden="true" />{l('sensitive')}
      </button>
      {f.narrowed && <Button variant="ghost" size="sm" onClick={clear}>{l('clear')}</Button>}
    </div>
  );
}
