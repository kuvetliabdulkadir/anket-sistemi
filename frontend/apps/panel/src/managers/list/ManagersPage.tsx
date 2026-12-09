// Yöneticiler ve Yetkiler (tasarım 7.8, "/yoneticiler"; yalnız admin): yöneticiler listesi.
// Süzgeç (arama, paket, durum, üst yönetici) adreste tutulur (?q=&paket=&durum=&ust=); Tablo / Hiyerarşi geçişi (?gorunum=agac).
//
// Dosya haritası (managers/):
//   queries.ts              sorgular + refreshManagers (yetki değişince her şeyi yeniler)
//   ManagersTabs.tsx        Yöneticiler · Onay bekleyenler · Yetki paketleri
//   PermissionChecklist.tsx gruplanmış yetki kutuları (detay + paket penceresi)
//   useManagerActions.tsx   pasife al / aktifleştir / anketleri devret (liste + detay)
//   managers.css            bu ekranların stilleri
//   list/                   bu sayfa: ManagerTable (tablo + kart), HierarchyView, AddManagerModal, TransferDialog
//   pending/                Onay bekleyenler sekmesi
//   detail/                 yönetici detayı (Genel · Özellik yetkileri · Gönderim kapsamı · Alt yöneticiler · Anketler · Etkinlik)
//   packages/               Yetki paketleri sekmesi
import { Select } from '../../components/Select';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Network, Search, SearchX, Table2, UserPlus, Users } from 'lucide-react';
import type { ManagerQuery } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, EmptyState, Skeleton } from '@anket/ui';
import { AdminLoadError } from '../../components/AdminLoadError';
import { useMe } from '../../auth';
import { SearchSelect } from '../../components/SearchSelect';
import { useDebounced } from '../../hooks/useDebounced';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { ManagersTabs } from '../ManagersTabs';
import { useManagers, usePackages } from '../queries';
import { useManagerActions } from '../useManagerActions';
import { AddManagerModal } from './AddManagerModal';
import { HierarchyView } from './HierarchyView';
import { ManagerCards, ManagerTable } from './ManagerTable';
import '../../surveys/list/list.css';
import '../../dispatches/dispatches.css';
import '../../people/people.css';
import '../managers.css';

export function ManagersPage() {
  const { t } = useTranslation('admin');
  const [sp, setSp] = useSearchParams();
  const wide = useMediaQuery('(min-width: 1000px)');
  const me = useMe().data;
  const pkgs = usePackages().data ?? [];
  const all = useManagers({ status: 'all' }).data?.items ?? []; // üst yönetici seçeneği için
  const tree = sp.get('gorunum') === 'agac';
  const query: ManagerQuery = {
    q: sp.get('q') ?? undefined,
    status: (sp.get('durum') as ManagerQuery['status']) ?? 'active',
    packageId: sp.get('paket') ?? undefined,
    parentId: sp.get('ust') ?? undefined,
    twoFactor: sp.get('iki-asama') === 'yok' ? 'off' : undefined,
  };
  const { data, isLoading, isError, error, refetch } = useManagers(query);
  const actions = useManagerActions(me?.id ?? '');
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState(query.q ?? '');
  const term = useDebounced(q, 300);

  const set = (k: string, v?: string) => setSp((prev) => { const n = new URLSearchParams(prev); if (v) n.set(k, v); else n.delete(k); return n; }, { replace: true });
  useEffect(() => { if ((term || undefined) !== query.q) set('q', term || undefined); }, [term]);
  const filtered = !!(query.q || query.packageId || query.parentId || query.twoFactor || query.status !== 'active');
  const clear = () => { setQ(''); setSp(tree ? { gorunum: 'agac' } : {}, { replace: true }); };
  const items = data?.items ?? [];
  const f = (k: string) => t(`mgr.filter.${k}`);

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">{t('mgr.title')}</h1>
        <div className="page-head__acts">
          <div className="seg" role="group" aria-label={t('mgr.view.label')}>
            <button type="button" className={'seg__btn' + (!tree ? ' is-active' : '')} aria-pressed={!tree} onClick={() => set('gorunum')}>
              <Table2 size={14} aria-hidden="true" /> {t('mgr.view.table')}
            </button>
            <button type="button" className={'seg__btn' + (tree ? ' is-active' : '')} aria-pressed={tree} onClick={() => set('gorunum', 'agac')}>
              <Network size={14} aria-hidden="true" /> {t('mgr.view.tree')}
            </button>
          </div>
          <Button icon={UserPlus} disabled={isError} onClick={() => setAdding(true)}>{t('mgr.add.button')}</Button>
        </div>
      </div>
      <ManagersTabs />

      {/* Süzgeçler yalnız süzülecek bir liste varken görünür: yükleme hatasında ve hiç kayıt yokken gizlenir */}
      {!isError && !(data && items.length === 0 && !filtered) && <div className="fbar" role="search" aria-label={f('label')}>
        <label className="fbar__search">
          <Search size={16} aria-hidden="true" />
          <span className="sr-only">{f('search')}</span>
          <input className="ui-input" type="search" value={q} placeholder={f('searchPh')} onChange={(e) => setQ(e.target.value)} />
        </label>
        <Select className="ui-input fbar__select" aria-label={f('package')} value={query.packageId ?? ''} onChange={(e) => set('paket', e.target.value || undefined)}>
          <option value="">{f('packageAll')}</option>
          <option value="admin">{t('mgr.admin')}</option>
          {pkgs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
        <Select className="ui-input fbar__select" aria-label={f('status')} value={query.status} onChange={(e) => set('durum', e.target.value === 'active' ? undefined : e.target.value)}>
          <option value="active">{t('mgr.status.active')}</option>
          <option value="inactive">{t('mgr.status.inactive')}</option>
          <option value="all">{f('statusAll')}</option>
        </Select>
        <SearchSelect className="fbar__select" aria-label={f('parent')} value={query.parentId ?? ''} emptyLabel={f('parentAll')}
          noMatch={t('mgr.gen.parentNoMatch')}
          options={all.filter((m) => all.some((c) => c.parentId === m.id)).map((m) => ({ value: m.id, label: m.name }))}
          onChange={(v) => set('ust', v || undefined)} />
        <label className="fbar__chk">
          <input type="checkbox" checked={!!query.twoFactor} onChange={(e) => set('iki-asama', e.target.checked ? 'yok' : undefined)} />
          {f('no2fa')}
        </label>
        {filtered && <Button variant="ghost" size="sm" onClick={clear}>{f('clear')}</Button>}
      </div>}

      {isLoading ? (
        <div className="list-skeleton" aria-busy="true">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} height={52} />)}</div>
      ) : isError || !data ? (
        <AdminLoadError error={error} title={t('mgr.loadError')} onRetry={refetch} />
      ) : items.length === 0 ? (
        filtered
          ? <EmptyState icon={SearchX} title={t('mgr.filteredEmpty')} action={<Button variant="secondary" onClick={clear}>{f('clear')}</Button>} />
          : <EmptyState icon={Users} title={t('mgr.empty')} />
      ) : tree ? (
        <HierarchyView items={items} />
      ) : (
        <>
          <p className="muted small plist__count">{t('mgr.count', { count: items.length })}</p>
          {wide ? <ManagerTable items={items} menu={actions.menu} /> : <ManagerCards items={items} menu={actions.menu} />}
        </>
      )}
      {actions.dialogs}
      <AddManagerModal open={adding} onClose={() => setAdding(false)} />
    </>
  );
}
