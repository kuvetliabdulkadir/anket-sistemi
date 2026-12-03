// Aksiyonlar sayfası (Faz 6): süzgeçli liste + detay çekmecesi. /aksiyonlar/:id çekmeceyi açar
// (e-postadaki bağlantı bunu kullanır); süzgeç adres çubuğunda kalır.
import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { ListChecks, Plus, Search, SearchX } from 'lucide-react';
import { ApiError, type Me } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, EmptyState, ErrorState, ForbiddenState, Skeleton } from '@anket/ui';
import { can } from '../auth';
import { Select } from '../components/Select';
import { UnitSelect } from '../components/UnitSelect';
import { useDebounced } from '../hooks/useDebounced';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useUnitTree } from '../people/queries';
import { ActionDrawer } from './ActionDrawer';
import { ActionForm } from './ActionForm';
import { ActionCards, ActionTable } from './ActionTable';
import { useActionList } from './queries';
import { DURUM, useActionParams } from './useActionParams';
import '../surveys/list/list.css';
import '../dispatches/dispatches.css';
import './actions.css';

export function ActionsPage({ me }: { me: Me }) {
  const { t } = useTranslation('panel');
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const wide = useMediaQuery('(min-width: 900px)');
  const p = useActionParams();
  const { data, isLoading, isError, error, refetch } = useActionList(p.query);
  const units = useUnitTree().data?.units ?? [];
  const [yeni, setYeni] = useState(false);
  const manage = can(me, 'action.manage');

  const [q, setQ] = useState(p.query.q ?? '');
  const term = useDebounced(q, 300);
  useEffect(() => {
    if ((term || undefined) !== p.query.q) p.set('q', term || undefined);
  }, [term]);

  const ac = (x: string) => navigate({ pathname: `/aksiyonlar/${x}`, search: location.search });
  const kapat = () => navigate({ pathname: '/aksiyonlar', search: location.search });
  const items = data?.items ?? [];
  const sayfalar = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const sayfa = p.query.page ?? 1;
  // Liste boşken düğme yalnız boş ekranda görünür (üstte çift olmasın)
  const bos = !!data && !isError && items.length === 0 && !p.filtered;
  const newBtn = manage ? <Button icon={Plus} onClick={() => setYeni(true)}>{t('act.new')}</Button> : null;

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">{t('menu.actions')}</h1>
        {!bos && newBtn}
      </div>

      <div className="fbar actfbar" role="search" aria-label={t('act.filter.label')}>
        <label className="fbar__search">
          <Search size={16} aria-hidden="true" />
          <span className="sr-only">{t('act.filter.search')}</span>
          <input className="ui-input" type="search" value={q} placeholder={t('act.filter.searchPh')} onChange={(e) => setQ(e.target.value)} />
        </label>
        <Select className="ui-input fbar__select" aria-label={t('act.filter.state')} value={p.durum} onChange={(e) => p.set('durum', e.target.value === 'acik' ? undefined : e.target.value)}>
          {Object.keys(DURUM).map((k) => <option key={k} value={k}>{t(`act.filter.s.${k}`)}</option>)}
        </Select>
        <Select className="ui-input fbar__select" aria-label={t('act.filter.owner')} value={p.query.owner === 'me' ? 'ben' : ''} onChange={(e) => p.set('sorumlu', e.target.value || undefined)}>
          <option value="">{t('act.filter.ownerAll')}</option>
          <option value="ben">{t('act.filter.ownerMe')}</option>
        </Select>
        <UnitSelect units={units} className="fbar__select" aria-label={t('act.filter.unit')} value={p.query.unit ?? ''} empty={t('act.filter.unitAll')} onChange={(v) => p.set('birim', v || undefined)} />
        <label className="actchk">
          <input type="checkbox" checked={!!p.query.overdue} onChange={(e) => p.set('gecikmis', e.target.checked ? '1' : undefined)} />
          {t('act.filter.overdue')}
        </label>
        {p.filtered && <Button variant="ghost" size="sm" onClick={() => { setQ(''); p.clear(); }}>{t('surveys.clearFilters')}</Button>}
      </div>

      {isLoading ? (
        <div className="list-skeleton" aria-busy="true">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} height={56} />)}</div>
      ) : error instanceof ApiError && error.status === 403 ? (
        // Aksiyonlar Ayarlar'dan kapatıldıysa sunucu 403 döner
        <ForbiddenState title={t('forbidden.title')} text={t('forbidden.text')} />
      ) : isError || !data ? (
        <ErrorState title={t('act.loadError')} action={<Button variant="secondary" onClick={() => refetch()}>{t('actions.retry', { ns: 'common' })}</Button>} />
      ) : items.length === 0 && !p.filtered ? (
        <EmptyState icon={ListChecks} title={t('act.empty')} text={t(manage ? 'act.emptyText' : 'act.emptyTextView')} action={newBtn} />
      ) : items.length === 0 ? (
        <EmptyState icon={SearchX} title={t('act.filteredEmpty')} action={<Button variant="secondary" onClick={() => { setQ(''); p.clear(); }}>{t('surveys.clearFilters')}</Button>} />
      ) : (
        <>
          <p className="muted small plist__count">{t('act.count', { count: data.total })}</p>
          {wide ? <ActionTable items={items} selected={id ?? null} onOpen={ac} /> : <ActionCards items={items} onOpen={ac} />}
          {sayfalar > 1 && (
            <nav className="actpager" aria-label={t('act.pager')}>
              <Button variant="secondary" size="sm" disabled={sayfa <= 1} onClick={() => p.set('sayfa', String(sayfa - 1))}>{t('reports.cm.prev')}</Button>
              <span className="table__num">{t('people.page', { page: sayfa, pages: sayfalar })}</span>
              <Button variant="secondary" size="sm" disabled={sayfa >= sayfalar} onClick={() => p.set('sayfa', String(sayfa + 1))}>{t('reports.cm.next')}</Button>
            </nav>
          )}
        </>
      )}

      <ActionDrawer id={id ?? null} onClose={kapat} />
      <ActionForm open={yeni} onClose={() => setYeni(false)} />
    </>
  );
}
