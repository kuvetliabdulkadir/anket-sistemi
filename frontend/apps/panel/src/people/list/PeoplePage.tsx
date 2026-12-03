// Kişiler ve Gruplar (tasarım 7.6, "/kisiler"): kapsamdaki kişiler — süzgeçler, tablo/kart, toplu işlem, kişi çekmecesi.
//
// Dosya haritası (people/):
//   queries.ts        kişi, grup, birim sorguları + refreshDirectory (değişiklikten sonra hepsini yeniler)
//   PeopleTabs.tsx    Kişiler · Gruplar · İçe aktarmalar
//   people.css        bu ekranların stilleri
//   list/             bu sayfa: usePeopleParams (?q=…), PeopleFilters, PeopleList (tablo + kart), cells, BulkActions, useRowMenu
//   person/           kişi çekmecesi: PersonDrawer (kaydetme akışı), PersonForm, DuplicateDialog, HistoryList
//   groups/           Gruplar sekmesi
//   import/           Excel ile içe aktarma ve pasife alma sihirbazları, İçe aktarmalar sekmesi
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { FileDown, FileUp, SearchX, UserMinus, UserPlus, Users } from 'lucide-react';
import { peopleApi } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, EmptyState, ErrorState, Skeleton } from '@anket/ui';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { downloadXlsx } from '../../lib/xlsx';
import { PeopleTabs } from '../PeopleTabs';
import { PersonDrawer } from '../person/PersonDrawer';
import { usePeople, useUnitTree } from '../queries';
import { BulkActions } from './BulkActions';
import { PeopleFilters } from './PeopleFilters';
import { PeopleCards, PeopleTable } from './PeopleList';
import { usePeopleParams } from './usePeopleParams';
import { roleName, usePersonRoles } from '../../hooks/usePersonRoles';
import { useRowMenu } from './useRowMenu';
import '../../surveys/list/list.css';
import '../../dispatches/dispatches.css';
import '../people.css';

export function PeoplePage({ canImport }: { canImport: boolean }) {
  const { t } = useTranslation('panel');
  const { roles: katalog } = usePersonRoles();
  const p = usePeopleParams();
  const [sp, setSp] = useSearchParams();
  const wide = useMediaQuery('(min-width: 1000px)');
  const tree = useUnitTree();
  const { data, isLoading, isError, refetch } = usePeople(p.query);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [drawer, setDrawer] = useState<{ id: string | null; tab: 'form' | 'history' } | null>(null);
  const items = data?.items ?? [];
  const { menu, dialog } = useRowMenu((id, tab) => setDrawer({ id, tab }));
  const kisi = sp.get('kisi');

  // Başka sayfadan ?kisi=… ile gelinirse o kişinin çekmecesi açılır
  useEffect(() => {
    if (kisi) setDrawer({ id: kisi, tab: 'form' });
  }, [kisi]);
  useEffect(() => setSelected(new Set()), [p.query.page, p.query.q, p.query.type, p.query.unitId, p.query.status]);

  const close = () => {
    setDrawer(null);
    if (kisi) setSp((prev) => { const n = new URLSearchParams(prev); n.delete('kisi'); return n; }, { replace: true });
  };

  async function exportList() {
    const { items: rows } = await peopleApi.exportRows({ ...p.query, page: undefined });
    downloadXlsx(`kisiler_${new Date().toISOString().slice(0, 10)}`, [
      [t('people.col.firstName'), t('people.col.lastName'), t('people.col.roles'), t('people.col.unit'), t('people.col.phone'), t('people.col.ref'), t('people.col.sms'), t('people.col.whatsapp'), t('people.col.email'), t('people.col.source'), t('people.col.status')],
      // Dışa aktarmada kişinin TÜM rolleri tek hücrede, virgülle.
      ...rows.map((r) => [r.firstName, r.lastName, r.roles.map((c) => roleName(katalog, c)).join(', '), r.unitName, r.phoneMasked ?? '', r.externalRef ?? '',
        t(r.smsOk ? 'people.yes' : 'people.no'), t(r.whatsappOk ? 'people.yes' : 'people.no'), t(r.emailOk ? 'people.yes' : 'people.no'),
        t(`people.source.${r.source}`), t(r.active ? 'people.active' : 'people.inactive')]),
    ]);
  }

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const page = p.query.page ?? 1;
  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const open = (id: string) => setDrawer({ id, tab: 'form' });
  const addNew = () => setDrawer({ id: null, tab: 'form' });

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">{t('menu.people')}</h1>
        <div className="page-head__acts">
          <Button variant="ghost" icon={FileDown} onClick={exportList}>{t('people.export')}</Button>
          {canImport && <Link to="/kisiler/pasife-al" className="ui-btn ui-btn--secondary ui-btn--md"><UserMinus size={16} aria-hidden="true" />{t('people.bulkDeactivate')}</Link>}
          {canImport && <Link to="/kisiler/ice-aktar" className="ui-btn ui-btn--secondary ui-btn--md"><FileUp size={16} aria-hidden="true" />{t('people.import')}</Link>}
          {/* Hiç kişi yokken ekleme düğmesi yalnız boş ekranda görünür */}
          {!(data && data.items.length === 0 && !p.filtered) && <Button icon={UserPlus} onClick={addNew}>{t('people.add')}</Button>}
        </div>
      </div>
      <PeopleTabs />
      {/* Süzgeçler yalnız süzülecek bir liste varken görünür: yükleme hatasında ve hiç kayıt yokken gizlenir */}
      {!isError && !(data && data.items.length === 0 && !p.filtered) && <PeopleFilters p={p} units={tree.data?.units ?? []} />}
      {selected.size > 0 && (
        <BulkActions
          ids={[...selected]}
          units={tree.data?.units ?? []}
          // Seçimin tamamı pasifse çubuk "Aktif yap" gösterir. Yalnız görünen satırlara
          // bakılır; seçim sayfa değişince zaten temizleniyor.
          allPassive={items.filter((x) => selected.has(x.id)).every((x) => !x.active)}
          onDone={() => setSelected(new Set())}
        />
      )}

      {isLoading ? (
        <div className="list-skeleton" aria-busy="true">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} height={52} />)}</div>
      ) : isError || !data ? (
        <ErrorState title={t('people.loadError')} action={<Button variant="secondary" onClick={() => refetch()}>{t('error.retry')}</Button>} />
      ) : items.length === 0 && !p.filtered ? (
        <EmptyState icon={Users} title={t('people.emptyTitle')} text={t('people.emptyText')}
          action={<Button variant="secondary" onClick={addNew}>{t('people.addOne')}</Button>} />
      ) : items.length === 0 ? (
        <EmptyState icon={SearchX} title={t('people.filteredEmpty')} action={<Button variant="secondary" onClick={p.clear}>{t('surveys.clearFilters')}</Button>} />
      ) : (
        <>
          <p className="muted small plist__count">{t('people.count', { count: data.total })}</p>
          {wide ? (
            <PeopleTable items={items} canReveal={data.canRevealPhone} selected={selected} onToggle={toggle} menu={menu} onOpen={open}
              onToggleAll={(on) => setSelected(on ? new Set([...selected, ...items.map((x) => x.id)]) : new Set())} />
          ) : (
            <PeopleCards items={items} menu={menu} onOpen={open} />
          )}
          {pages > 1 && (
            <nav className="plist__pager" aria-label={t('people.pager')}>
              <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => p.set('sayfa', String(page - 1))}>{t('reports.cm.prev')}</Button>
              <span className="table__num">{t('people.page', { page, pages })}</span>
              <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => p.set('sayfa', String(page + 1))}>{t('reports.cm.next')}</Button>
            </nav>
          )}
        </>
      )}
      {dialog}
      <PersonDrawer open={!!drawer} id={drawer?.id ?? null} startTab={drawer?.tab} onClose={close} />
    </>
  );
}
