// Anket detayındaki "Gönderimler" sekmesi: bu anketin gönderimleri (Gönderimler listesiyle aynı tablo/kart).
import { Link } from 'react-router';
import { Plus, Send } from 'lucide-react';
import { useTranslation } from '@anket/i18n';
import { Button, EmptyState, ErrorState, Skeleton } from '@anket/ui';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { WaveCards, WaveTable } from './list/WaveList';
import { useWaveList } from './queries';
import './dispatches.css';

export function SurveyWavesTab({ surveyId, canSend }: { surveyId: string; canSend: boolean }) {
  const { t } = useTranslation('panel');
  const wide = useMediaQuery('(min-width: 900px)');
  const { data, isLoading, isError, refetch } = useWaveList({ status: 'all', surveyId });
  const items = data?.items ?? [];
  const newBtn = canSend ? <Link to={`/gonderimler/yeni?anket=${surveyId}`}><Button icon={Plus}>{t('waves.new')}</Button></Link> : undefined;

  if (isLoading) return <div className="list-skeleton"><Skeleton height={56} /><Skeleton height={56} /></div>;
  if (isError) return <ErrorState title={t('waves.loadError')} action={<Button variant="secondary" onClick={() => refetch()}>{t('error.retry')}</Button>} />;
  if (!items.length) return <EmptyState icon={Send} title={t('surveyDetail.noWaves')} action={newBtn} />;
  return (
    <div className="survey-waves">
      {newBtn && <div className="survey-waves__head">{newBtn}</div>}
      {wide ? <WaveTable items={items} /> : <WaveCards items={items} />}
    </div>
  );
}
