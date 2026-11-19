// Şablonlar (tasarım 7.3, /sablonlar): Herkese açık · Benim şablonlarım, kategori listesi, arama, kart ızgarası.
// Hiç şablon yoksa sekmeler gizlenir; bilgi yazısı ve "Anketten şablon" düğmesi görünür (19 Kasım kararı).
// Sekme ve kategori adreste tutulur (?tur=benim&kategori=cat-2). Şablon sayısı az olduğu için
// süzme tarayıcıda yapılır; liste büyürse sunucu tarafına alınır (templates.list parametreleri).
//
// Dosya haritası (templates/):
//   TemplatesPage.tsx    bu sayfa          CategoryNav.tsx     sol kategori listesi (telefonda açılır liste)
//   TemplateCard.tsx     şablon kartı      TemplateDrawer.tsx  önizleme çekmecesi
//   UseTemplateModal.tsx "Kullan": ad sor → taslak → editör
//   EditTemplateModal.tsx bilgileri düzenle useTemplateMenu.tsx ⋯ menüsü + sil / herkese aç / gizle
//   NewTemplateModal.tsx "Anketten şablon": anket seç → şablon olarak kaydet
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { LayoutTemplate, Plus, Search, SearchX } from 'lucide-react';
import { foldName, type Me, type TemplateSummary } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, EmptyState, ErrorState, Skeleton } from '@anket/ui';
import { can } from '../auth';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useCategories, useTemplates } from '../surveys/queries';
import { useToast } from '../toast';
import { CategoryNav } from './CategoryNav';
import { NewTemplateModal } from './NewTemplateModal';
import { TemplateCard } from './TemplateCard';
import { TemplateDrawer } from './TemplateDrawer';
import { UseTemplateModal } from './UseTemplateModal';
import { useTemplateMenu } from './useTemplateMenu';
import '../surveys/list/list.css';
import './templates.css';

type Scope = TemplateSummary['scope'];

/** Sekme: Herkese açık = herkese açık olanlar; Benim = sahibi olduklarım (açık + gizli) */
const inTab = (x: TemplateSummary, s: Scope) => (s === 'mine' ? x.owned : x.scope === 'corporate');

export function TemplatesPage({ me }: { me: Me }) {
  const { t } = useTranslation('panel');
  const [sp, setSp] = useSearchParams();
  const wide = useMediaQuery('(min-width: 900px)');
  const { data = [], isLoading, isError, refetch } = useTemplates();
  const { data: cats = [] } = useCategories();
  const menu = useTemplateMenu(me);
  const [query, setQuery] = useState('');
  const [preview, setPreview] = useState<TemplateSummary | null>(null);
  const [using, setUsing] = useState<TemplateSummary | null>(null);
  const canUse = can(me, 'survey.create');
  const canSave = can(me, 'template.save');
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  /** Hiç şablon yok (ne herkese açık ne kendi): sekmeler yerine bilgi + yönlendirme */
  const none = !isLoading && !isError && data.length === 0;

  const scope: Scope = sp.get('tur') === 'benim' ? 'mine' : 'corporate';
  const catId = sp.get('kategori');
  const setParam = (k: string, v: string | null) =>
    setSp((prev) => {
      const next = new URLSearchParams(prev);
      if (v) next.set(k, v);
      else next.delete(k);
      if (k === 'tur') next.delete('kategori'); // sekme değişince kategori sıfırlanır
      return next;
    }, { replace: true });

  // Sekmedeki şablonlar → kategori sayıları → kategori + arama süzgeci
  const inScope = useMemo(() => data.filter((x) => inTab(x, scope)), [data, scope]);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    inScope.forEach((x) => x.categoryId && m.set(x.categoryId, (m.get(x.categoryId) ?? 0) + 1));
    return m;
  }, [inScope]);
  const q = foldName(query);
  const shown = inScope.filter(
    (x) => (!catId || x.categoryId === catId) && (!q || foldName(`${x.name} ${x.description}`).includes(q)),
  );

  const startUse = (tpl: TemplateSummary) => {
    setPreview(null);
    setUsing(tpl);
  };

  let body;
  if (isLoading) {
    body = <ul className="tgrid">{[1, 2, 3, 4, 5, 6].map((i) => <li key={i}><Skeleton height={210} /></li>)}</ul>;
  } else if (isError) {
    body = (
      <div className="state-fill">
        <ErrorState title={t('templates.loadError')} action={<Button variant="secondary" onClick={() => refetch()}>{t('error.retry')}</Button>} />
      </div>
    );
  } else if (none) {
    body = (
      <div className="state-fill">
        <EmptyState
          icon={LayoutTemplate}
          title={t('templates.emptyCorporate')}
          text={t(canSave ? 'templates.noneText' : 'templates.noneTextReadOnly')}
          action={canSave ? <Button icon={Plus} onClick={() => setCreating(true)}>{t('templates.new')}</Button> : undefined}
        />
      </div>
    );
  } else if (inScope.length === 0) {
    body = (
      <div className="state-fill">
        {scope === 'mine' ? (
          <EmptyState icon={LayoutTemplate} title={t('templates.emptyMineTitle')} text={t('templates.emptyMineText')} />
        ) : (
          <EmptyState icon={LayoutTemplate} title={t('templates.emptyCorporate')} />
        )}
      </div>
    );
  } else if (shown.length === 0) {
    body = (
      <EmptyState
        icon={SearchX}
        title={t('templates.noResults')}
        action={query ? <Button variant="secondary" onClick={() => setQuery('')}>{t('templates.clearSearch')}</Button> : undefined}
      />
    );
  } else {
    body = (
      <ul className="tgrid">
        {shown.map((tpl) => (
          <TemplateCard
            key={tpl.id}
            tpl={tpl}
            cat={cats.find((c) => c.id === tpl.categoryId)}
            canUse={canUse}
            menu={menu.itemsFor(tpl)}
            onPreview={() => setPreview(tpl)}
            onUse={() => startUse(tpl)}
          />
        ))}
      </ul>
    );
  }

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">{t('menu.templates')}</h1>
        {canSave && !none && <Button icon={Plus} onClick={() => setCreating(true)}>{t('templates.new')}</Button>}
      </div>

      {/* Yükleme hatasında sekmeler de gizlenir (sayılar yanlış 0 görünürdü) */}
      {!isError && !none && <div className="stabs" role="tablist" aria-label={t('templates.tabsLabel')}>
        {(['corporate', 'mine'] as Scope[]).map((s) => (
          <button
            key={s}
            type="button"
            role="tab"
            aria-selected={scope === s}
            className={'stabs__tab' + (scope === s ? ' is-active' : '')}
            onClick={() => setParam('tur', s === 'mine' ? 'benim' : null)}
          >
            {t(`templates.${s}`)}
            {!isLoading && <span className="stabs__count">{data.filter((x) => inTab(x, s)).length}</span>}
          </button>
        ))}
      </div>}

      <div className="tlayout">
        {inScope.length > 0 && (
          <CategoryNav cats={cats} counts={counts} total={inScope.length} value={catId} onChange={(id) => setParam('kategori', id)} compact={!wide} />
        )}
        <div className="tlayout__main">
          {inScope.length > 0 && (
            <label className="fbar__search tsearch">
              <Search size={16} aria-hidden="true" />
              <span className="sr-only">{t('templates.search')}</span>
              <input
                className="ui-input"
                type="search"
                value={query}
                maxLength={100}
                placeholder={t('templates.searchPlaceholder')}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
          )}
          {body}
        </div>
      </div>

      <TemplateDrawer tpl={preview} canUse={canUse} onClose={() => setPreview(null)} onUse={startUse} />
      <UseTemplateModal tpl={using} onClose={() => setUsing(null)} />
      <NewTemplateModal
        open={creating}
        onClose={() => setCreating(false)}
        onDone={() => {
          setCreating(false);
          setParam('tur', 'benim'); // yeni şablon "Benim şablonlarım"da
          toast(t('surveys.toast.templateSaved'));
        }}
      />
      {menu.dialogs}
    </>
  );
}
