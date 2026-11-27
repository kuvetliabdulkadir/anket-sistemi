// Gönderim detayı (tasarım 7.4.3, "/gonderimler/:id"): başlık + durum + eylemler, teslim hunisi, katılım,
// hatırlatmalar (isimli), başarısız mesajlar, kişi listeleri. Gönderiliyor iken 5 sn'de bir yenilenir.
//
// Dosya haritası (dispatches/detail/):
//   WaveDetailPage.tsx   bu sayfa          useWaveActions.tsx  Durdur / Uzat / Hatırlat / İptal + pencereler
//   FunnelCard.tsx       teslim hunisi     ParticipationCard.tsx  katılım (kilitliyse sayı yok)
//   FailedCard.tsx       başarısız mesajlar  PeopleCard.tsx  katılımcı / teslim listesi   RemindersCard.tsx
//   detail.css
import { Link, useParams } from 'react-router';
import { ArrowLeft, BellRing, CalendarClock, CalendarPlus, OctagonX, Pencil, XCircle } from 'lucide-react';
import { ApiError } from '@anket/api';
import { formatDateTime, useTranslation } from '@anket/i18n';
import { Button, EmptyState, ErrorState, PrivacyBadge, Skeleton } from '@anket/ui';
import { DashCard } from '../../dashboard/DashCard';
import { Channels, WaveStatusBadge } from '../cells';
import { useWave } from '../queries';
import { FailedCard } from './FailedCard';
import { FunnelCard } from './FunnelCard';
import { ParticipationCard } from './ParticipationCard';
import { PeopleCard } from './PeopleCard';
import { RemindersCard } from './RemindersCard';
import { useWaveActions } from './useWaveActions';
import '../../surveys/list/list.css';
import '../../surveys/detail/detail.css';
import '../../dashboard/dashboard.css';
import '../dispatches.css';
import './detail.css';

export function WaveDetailPage() {
  const { t } = useTranslation('panel');
  const { id = '' } = useParams();
  const { data: w, isLoading, error, refetch } = useWave(id);
  const actions = useWaveActions(w);

  const back = (
    <Link to="/gonderimler" className="back-link">
      <ArrowLeft size={16} aria-hidden="true" />
      {t('menu.dispatches')}
    </Link>
  );

  if (isLoading) return <>{back}<Skeleton height={36} width={360} /><div className="list-skeleton" style={{ marginTop: 24 }}><Skeleton height={240} /></div></>;
  if (error instanceof ApiError && error.status === 404) return <EmptyState title={t('wave.notFoundTitle')} text={t('wave.notFoundText')} action={back} />;
  if (error || !w) return <ErrorState title={t('wave.loadError')} action={<Button variant="secondary" onClick={() => refetch()}>{t('error.retry')}</Button>} />;

  const anon = w.privacy === 'anonymous';
  const c = actions.can;

  return (
    <>
      {back}
      <div className="page-head wave-head">
        <div className="wave-head__main">
          <h1 className="page-title">{w.name}</h1>
          <div className="wstatus">
            <WaveStatusBadge status={w.status} />
            <PrivacyBadge anonymous={anon} label={t(`surveys.filter.${anon ? 'anonymous' : 'named'}`)} />
            <Channels channels={w.channels} />
            <Link className="link-btn small" to={`/anketler/${w.surveyId}`}>{w.surveyTitle}</Link>
          </div>
        </div>
        <div className="wave-head__acts">
          {c.remind && <Button variant="secondary" icon={BellRing} onClick={() => actions.open('remind')}>{t('wave.actions.remind')}</Button>}
          {c.extend && <Button variant="secondary" icon={CalendarPlus} onClick={() => actions.open('extend')}>{t('wave.actions.extend')}</Button>}
          {c.stop && <Button variant="ghost" icon={OctagonX} onClick={() => actions.open('stop')}>{t('wave.actions.stop')}</Button>}
          {c.edit && <Button variant="secondary" icon={Pencil} onClick={() => actions.open('edit')}>{t('wave.actions.edit')}</Button>}
          {c.cancel && <Button variant="ghost" icon={XCircle} onClick={() => actions.open('cancel')}>{t('wave.actions.cancel')}</Button>}
        </div>
      </div>

      {w.status === 'scheduled' && w.startAt && (
        <p className="wave-band is-info"><CalendarClock size={16} aria-hidden="true" />{t('wave.band.scheduled', { date: formatDateTime(w.startAt) })}</p>
      )}
      {w.status === 'stopped' && <p className="wave-band"><OctagonX size={16} aria-hidden="true" />{t('wave.band.stopped')}</p>}

      <div className="wave-grid">
        <div className="dash-grid__col">
          <FunnelCard d={w.delivery} status={w.status} total={w.recipients} channels={w.channelStats} sendMode={w.sendMode} />
          <FailedCard waveId={w.id} failed={w.delivery.failed} />
          <PeopleCard w={w} />
        </div>
        <div className="dash-grid__col">
          <ParticipationCard w={w} />
          <RemindersCard w={w} />
          <DashCard title={t('wave.info.title')}>
            <dl className="dstats">
              <div><dt>{t('wave.info.recipients')}</dt><dd className="table__num">{w.recipients}</dd></div>
              <div><dt>{t('wave.info.start')}</dt><dd>{w.startAt ? formatDateTime(w.startAt) : '—'}</dd></div>
              <div><dt>{t('wave.info.end')}</dt><dd>{w.endAt ? formatDateTime(w.endAt) : '—'}</dd></div>
              {anon && <div><dt>{t('wave.info.threshold')}</dt><dd>{w.threshold}</dd></div>}
            </dl>
            {w.smsText && (
              <>
                <p className="trend__axis-title">{t('wave.info.sms')}</p>
                <p className="wz-phone__bubble">{w.smsText}</p>
              </>
            )}
          </DashCard>
        </div>
      </div>
      {actions.dialogs}
    </>
  );
}
