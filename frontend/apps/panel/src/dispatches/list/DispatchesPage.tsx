// Gönderimler (tasarım 7.4.1, "/gonderimler"): kişinin KENDİ gönderimleri — süzgeçler, tablo/kart.
//
// Dosya haritası (dispatches/):
//   queries.ts            gönderim sorguları (Gönderiliyor iken 5 sn'de bir yenilenir)
//   cells.tsx             durum rozeti, kanal ikonları, teslim, katılım hücreleri
//   dispatches.css        gönderim ekranlarının stilleri
//   list/                 bu liste: DispatchesPage, useWaveParams (?durum=…), WaveFilters, WaveList (tablo + kart)
//   wizard/               gönderim sihirbazı (/gonderimler/yeni)
//   detail/               gönderim detayı (/gonderimler/:id)
//   auto/                 otomatik gönderimler (/gonderimler/otomatik)
import { Link } from 'react-router';
import { Plus, SearchX, Send } from 'lucide-react';
import type { Me } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, EmptyState, ErrorState, Skeleton } from '@anket/ui';
import { can } from '../../auth';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { ucHenuzYok } from '../../lib/listState';
import { DispatchTabs } from '../auto/DispatchTabs';
import { useWaveList } from '../queries';
import { WaveFilters } from './WaveFilters';
import { WaveCards, WaveTable } from './WaveList';
import { useWaveParams } from './useWaveParams';
import '../../surveys/list/list.css';
import '../dispatches.css';

export function DispatchesPage({ me }: { me: Me }) {
  const { t } = useTranslation('panel');
  const p = useWaveParams();
  const wide = useMediaQuery('(min-width: 900px)');
  const { data, isLoading, isError, error, refetch } = useWaveList(p.query);
  const ucYok = isError && ucHenuzYok(error);
  const items = data?.items ?? [];
  const canSend = can(me, 'dispatch.send');

  // Liste boşken düğme yalnız boş ekranda görünür (üstte çift olmasın)
  const bos = !isLoading && (ucYok || (!isError && !!data && items.length === 0 && !p.filtered));
  const newBtn = canSend ? (
    <Link to="/gonderimler/yeni"><Button icon={Plus}>{t('waves.new')}</Button></Link>
  ) : undefined;

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">{t('menu.dispatches')}</h1>
        {!bos && newBtn}
      </div>
      <DispatchTabs me={me} />

      {data && (data.surveys.length > 0 || p.filtered) && <WaveFilters p={p} surveys={data.surveys} />}

      {isLoading ? (
        <div className="list-skeleton" aria-busy="true">
          {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} height={56} />)}
        </div>
      ) : (isError || !data) && !ucYok ? (
        <ErrorState title={t('waves.loadError')} action={<Button variant="secondary" onClick={() => refetch()}>{t('error.retry')}</Button>} />
      ) : ucYok || (items.length === 0 && !p.filtered) ? (
        <EmptyState icon={Send} title={t('waves.emptyTitle')} text={t('waves.emptyText')} action={newBtn} />
      ) : items.length === 0 ? (
        <EmptyState icon={SearchX} title={t('waves.filteredEmpty')} action={<Button variant="secondary" onClick={p.clear}>{t('waves.clearFilters')}</Button>} />
      ) : wide ? (
        <WaveTable items={items} />
      ) : (
        <WaveCards items={items} />
      )}
    </>
  );
}
