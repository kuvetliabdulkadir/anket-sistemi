// Raporlar (tasarım 7.5.1, "/raporlar"): kişinin KENDİ anketlerinin raporları — süzgeçler, tablo/kart.
//
// Dosya haritası (reports/):
//   queries.ts        rapor sorguları (gönderim seçimi her anahtarda)
//   reports.css       rapor ekranlarının stilleri
//   list/             bu liste: ReportsPage, ReportFilters (?durum=… + süzgeç çubuğu), ReportList (tablo + kart)
//   report/           anket raporu (/raporlar/:anketId): başlık, kilitli hal, sekmeler
//     summary/        Özet: KPI'lar, günlük katılım, boyut puanları
//     questions/      Sorular: soru tipine göre grafik kartları
//     breakdown/      Kırılımlar: birim / bayi / kişi türü
//     comments/       Yorumlar: maskeli açık uçlu cevaplar
//     export/         Excel ve PDF çıktısı
import { BarChart3, SearchX } from 'lucide-react';
import { Link } from 'react-router';
import { useTranslation } from '@anket/i18n';
import { Button, EmptyState, ErrorState, Skeleton } from '@anket/ui';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { ucHenuzYok } from '../../lib/listState';
import { useCategories } from '../../surveys/queries';
import { useReportList } from '../queries';
import { ReportFilters, useReportParams } from './ReportFilters';
import { ReportCards, ReportTable } from './ReportList';
import '../../surveys/list/list.css';
import '../../dispatches/dispatches.css';
import '../reports.css';

export function ReportsPage() {
  const { t } = useTranslation('panel');
  const p = useReportParams();
  const wide = useMediaQuery('(min-width: 900px)');
  const cats = useCategories().data ?? [];
  const { data, isLoading, isError, error, refetch } = useReportList(p.query);
  const ucYok = isError && ucHenuzYok(error);
  const items = data?.items ?? [];
  // Süzgeçler yalnız süzülecek bir liste varken görünür: yükleme hatasında ve hiç kayıt yokken gizlenir
  // (süzgeç sonucu boşsa görünür kalır, yoksa süzgeç temizlenemezdi).
  const showFilters = !isError && !!data && !(items.length === 0 && !p.filtered);

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">{t('menu.reports')}</h1>
      </div>
      {showFilters && <ReportFilters p={p} categories={cats} />}
      {isLoading ? (
        <div className="list-skeleton" aria-busy="true">
          {Array.from({ length: 5 }, (_, i) => <Skeleton key={i} height={56} />)}
        </div>
      ) : (isError || !data) && !ucYok ? (
        <ErrorState title={t('reports.loadError')} action={<Button variant="secondary" onClick={() => refetch()}>{t('error.retry')}</Button>} />
      ) : ucYok || (items.length === 0 && !p.filtered) ? (
        <EmptyState icon={BarChart3} title={t('reports.emptyTitle')} text={t('reports.emptyText')}
          action={<Link to="/gonderimler"><Button variant="secondary">{t('menu.dispatches')}</Button></Link>} />
      ) : items.length === 0 ? (
        <EmptyState icon={SearchX} title={t('reports.filteredEmpty')} action={<Button variant="secondary" onClick={p.clear}>{t('surveys.clearFilters')}</Button>} />
      ) : wide ? (
        <ReportTable items={items} cats={cats} />
      ) : (
        <ReportCards items={items} cats={cats} />
      )}
    </>
  );
}
