// Bekleyen Anketlerim (tasarım bölüm 8): çalışanın doldurmadığı anketler.
// "Doldur" → 60 sn'lik tek kullanımlık kod alınır → anket.ozbag.com yeni sekmede açılır.
// Tıklama saati hiçbir yerde tutulmaz. Sekmeye dönünce liste kendiliğinden yenilenir.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, Clock, ExternalLink, Inbox, ShieldCheck } from 'lucide-react';
import { meApi, type PendingSurvey } from '@anket/api';
import { formatDate, useTranslation } from '@anket/i18n';
import { Badge, Button, EmptyState, ErrorState, PrivacyBadge, Skeleton } from '@anket/ui';
import { FILL_URL } from '../config';

export function PendingPage() {
  const { t } = useTranslation('panel');
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['pending'], queryFn: meApi.pendingSurveys });

  return (
    <div className="pending">
      <h1 className="page-title">
        {t('pending.title')}
        {!!data?.length && <span className="page-title__count">{data.length}</span>}
      </h1>
      <p className="page-subtitle">{t('pending.subtitle')}</p>

      {isLoading ? (
        <div className="pending__list">
          <Skeleton height={132} />
          <Skeleton height={132} />
        </div>
      ) : isError ? (
        <div className="state-fill">
          <ErrorState
            title={t('pending.errorTitle')}
            action={<Button variant="secondary" onClick={() => refetch()}>{t('error.retry')}</Button>}
          />
        </div>
      ) : !data?.length ? (
        // Kişi kaydı eşleşmediyse de aynı ekran (teknik ayrıntı gösterilmez)
        <div className="state-fill">
          <EmptyState icon={Inbox} title={t('pending.emptyTitle')} text={t('pending.emptyText')} />
        </div>
      ) : (
        <>
          <div className="pending__list">
            {data.map((s) => <PendingCard key={s.inviteId} survey={s} />)}
          </div>
          <p className="pending__note">
            <ShieldCheck size={16} aria-hidden="true" />
            {t('pending.note')}
          </p>
        </>
      )}
    </div>
  );
}

function PendingCard({ survey }: { survey: PendingSurvey }) {
  const { t } = useTranslation('panel');
  const [state, setState] = useState<'idle' | 'busy' | 'opened' | 'blocked'>('idle');
  const [blockedUrl, setBlockedUrl] = useState('');

  // Son gün: bugün bitiyorsa "Bugün 23:59", 48 saatten azsa turuncu
  const end = new Date(survey.deadline);
  const msLeft = end.getTime() - Date.now();
  const isToday = end.toDateString() === new Date().toDateString();
  const urgent = msLeft < 48 * 3600000;
  const daysLeft = Math.max(0, Math.floor(msLeft / 86400000));
  const when = isToday
    ? t('pending.today', { time: end.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) })
    : `${formatDate(survey.deadline, { day: 'numeric', month: 'long' })} · ${t('pending.daysLeft', { count: daysLeft })}`;

  async function open() {
    // Yeni sekme tıklama anında açılır (sonra açılırsa tarayıcı engeller), adres kod gelince verilir
    const win = window.open('about:blank', '_blank');
    if (win) win.opener = null; // açılan sayfa bu sayfaya erişemesin (güvenlik)
    setState('busy');
    try {
      const { code } = await meApi.launchSurvey(survey.inviteId);
      const url = `${FILL_URL}/p/${encodeURIComponent(code)}`;
      if (win) {
        win.location.href = url;
        setState('opened');
      } else {
        setBlockedUrl(url);
        setState('blocked');
      }
    } catch {
      win?.close();
      setState('idle');
    }
  }

  return (
    <article className="pending-card">
      <div className="pending-card__head">
        <h2 className="pending-card__title">{survey.title}</h2>
        <PrivacyBadge anonymous={survey.privacy === 'anonymous'} label={t(`pending.${survey.privacy === 'anonymous' ? 'anonymous' : 'named'}`)} />
      </div>
      {survey.description && <p className="pending-card__desc">{survey.description}</p>}
      <div className="pending-card__meta">
        <span className={urgent ? 'is-urgent' : ''}>
          <CalendarDays size={16} aria-hidden="true" />
          {when}
        </span>
        <span>
          <Clock size={16} aria-hidden="true" />
          {t('pending.minutes', { count: survey.estimatedMinutes })}
        </span>
        {survey.inProgress && <Badge tone="info">{t('pending.inProgress')}</Badge>}
      </div>
      <div className="pending-card__foot">
        {state === 'opened' && <span className="muted">{t('pending.opened')}</span>}
        {state === 'blocked' && (
          <span className="muted">
            {t('pending.popupBlocked')}{' '}
            <a href={blockedUrl} target="_blank" rel="noopener noreferrer">{t('pending.openHere')}</a>
          </span>
        )}
        <Button icon={ExternalLink} loading={state === 'busy'} onClick={open}>
          {t('pending.fill')}
        </Button>
      </div>
    </article>
  );
}
