// Anketlerim (tasarım 7.2): kişinin KENDİ anketleri — sekmeler, süzgeçler, tablo/kart, satır ve toplu eylemler.
//
// Dosya haritası (surveys/list/):
//   SurveysPage.tsx     bu sayfa: parçaları birleştirir, seçim + Excel'e aktarma
//   useListParams.ts    süzgeçler adres çubuğunda (?durum=aktif …)
//   StatusTabs.tsx      durum sekmeleri + sayılar
//   FilterBar.tsx       arama, gizlilik, kategori, dönem, sıralama, görünüm
//   SurveyTable.tsx     tablo görünümü        SurveyCards.tsx  kart görünümü (telefonda her zaman)
//   cells.tsx           katılım, kilit, son gün, durum ipucu hücreleri
//   useSurveyActions.tsx duruma göre ⋯ menüsü + eylem çağrıları + pencereler
//   ActionDialogs.tsx   onay ve süre uzatma pencereleri
//   BulkBar.tsx         toplu işlem çubuğu
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ClipboardList, Plus, SearchX } from 'lucide-react';
import { surveyListApi, type SurveySummary } from '@anket/api';
import { formatDate, useTranslation } from '@anket/i18n';
import { Button, EmptyState, ErrorState, Skeleton } from '@anket/ui';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { ucHenuzYok } from '../../lib/listState';
import { downloadXlsx } from '../../lib/xlsx';
import { useToast } from '../../toast';
import { NewSurveyModal } from '../NewSurveyModal';
import { qk, useCategories, useSurveyList } from '../queries';
import { BulkBar } from './BulkBar';
import { FilterBar } from './FilterBar';
import { StatusTabs } from './StatusTabs';
import { SurveyCards } from './SurveyCards';
import { SurveyTable } from './SurveyTable';
import { useListParams } from './useListParams';
import { useSurveyActions } from './useSurveyActions';
import './list.css';

export function SurveysPage({ startNew = false }: { startNew?: boolean }) {
  const { t } = useTranslation('panel');
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const p = useListParams();
  const wide = useMediaQuery('(min-width: 900px)');
  const { data, isLoading, isError, error, refetch } = useSurveyList(p.query);
  const { data: cats = [] } = useCategories();
  const actions = useSurveyActions();
  const [newOpen, setNewOpen] = useState(startNew);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const items = data?.items ?? [];
  const view = wide ? p.view : 'cards';

  // Süzgeç değişince listede olmayan seçimler düşer
  useEffect(() => {
    setSelected((prev) => new Set([...prev].filter((id) => items.some((s) => s.id === id))));
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleAll = () => setSelected(items.every((s) => selected.has(s.id)) ? new Set() : new Set(items.map((s) => s.id)));

  const archive = useMutation({
    mutationFn: () => surveyListApi.archive([...selected]),
    onSuccess: ({ count }) => {
      toast(count ? t('surveys.toast.archived', { count }) : t('surveys.toast.archiveNone'));
      setSelected(new Set());
      qc.invalidateQueries({ queryKey: qk.surveys });
    },
    onError: () => toast(t('surveys.toast.error')),
  });

  // Seçili satırların listesi (yalnız ekranda görünen bilgiler; kilitliyse sayı yok)
  function exportList() {
    const c = (k: string) => t(`surveys.exportCols.${k}`);
    const rows = items
      .filter((s) => selected.has(s.id))
      .map((s: SurveySummary) => [
        s.title,
        cats.find((x) => x.id === s.categoryId)?.name ?? '',
        t(`surveyStatus.${s.status}`),
        t(`surveys.filter.${s.privacy === 'anonymous' ? 'anonymous' : 'named'}`),
        s.locked ? t('surveys.locked') : s.participation?.invited ?? '',
        s.locked ? t('surveys.locked') : s.participation?.completed ?? '',
        s.deadline ? formatDate(s.deadline) : '',
        formatDate(s.updatedAt),
      ]);
    downloadXlsx(t('surveys.exportFile'), [
      ['title', 'category', 'status', 'privacy', 'invited', 'completed', 'deadline', 'updated'].map(c),
      ...rows,
    ]);
    toast(t('surveys.toast.exported'));
  }

  const newBtn = <Button icon={Plus} onClick={() => setNewOpen(true)}>{t('surveys.new')}</Button>;
  const noSurveysAtAll = data && !p.filtered && Object.values(data.counts).every((n) => n === 0);

  // Süzgeçler yalnız süzülecek bir liste varken görünür: yükleme hatasında ve hiç kayıt yokken gizlenir
  // (süzgeç sonucu boşsa görünür kalır, yoksa süzgeç temizlenemezdi).
  // Uç henüz yoksa hata değil, boş liste gösterilir.
  const ucYok = isError && ucHenuzYok(error);
  const showFilters = !isError && !noSurveysAtAll;

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">{t('menu.surveys')}</h1>
        {/* Hiç anket yokken düğme yalnız boş ekranda görünür (üstte çift olmasın) */}
        {!(ucYok || noSurveysAtAll) && newBtn}
      </div>

      {showFilters && <StatusTabs value={p.query.status} counts={data?.counts} onChange={p.setStatus} />}
      {showFilters && <FilterBar p={p} showViewToggle={wide} />}

      {selected.size > 0 && (
        <BulkBar
          count={selected.size}
          busy={archive.isPending}
          onArchive={() => archive.mutate()}
          onExport={exportList}
          onClear={() => setSelected(new Set())}
        />
      )}

      {isLoading ? (
        <div className="list-skeleton" aria-busy="true">
          {Array.from({ length: 8 }, (_, i) => <Skeleton key={i} height={52} />)}
        </div>
      ) : isError && !ucYok ? (
        <ErrorState title={t('surveys.loadError')} action={<Button variant="secondary" onClick={() => refetch()}>{t('error.retry')}</Button>} />
      ) : ucYok || noSurveysAtAll ? (
        <EmptyState icon={ClipboardList} title={t('surveys.emptyTitle')} text={t('surveys.emptyText')} action={newBtn} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={SearchX}
          title={t('surveys.filteredEmpty')}
          action={p.filtered ? <Button variant="secondary" onClick={p.clearFilters}>{t('surveys.clearFilters')}</Button> : undefined}
        />
      ) : view === 'table' ? (
        <SurveyTable
          items={items} cats={cats} selected={selected} onToggle={toggle} onToggleAll={toggleAll}
          itemsFor={actions.itemsFor} menuLabel={actions.menuLabel}
        />
      ) : (
        <SurveyCards items={items} cats={cats} selected={selected} onToggle={toggle} itemsFor={actions.itemsFor} menuLabel={actions.menuLabel} />
      )}

      {actions.dialogs}
      <NewSurveyModal
        open={newOpen}
        onClose={() => {
          setNewOpen(false);
          if (startNew) navigate('/anketler', { replace: true }); // /anketler/yeni adresinden gelindiyse
        }}
      />
    </>
  );
}
