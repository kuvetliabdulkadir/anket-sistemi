// Genel Bakış'ın küçük kartları: Yaklaşan, Otomatik gönderimler, Sistem (yalnız admin).
import { Link } from 'react-router';
import { CalendarClock, Hourglass, TriangleAlert } from 'lucide-react';
import { formatDateTime, useTranslation } from '@anket/i18n';
import { Badge } from '@anket/ui';
import { DashCard } from './DashCard';
import { useAutomations, useSystem, useUpcoming } from './queries';

const nf = new Intl.NumberFormat('tr-TR');

/** Planlı gönderimler ve bitecek anketler, zaman sırasıyla */
export function UpcomingCard() {
  const { t } = useTranslation('panel');
  const { data = [], isLoading, isError, refetch } = useUpcoming();
  return (
    <DashCard title={t('dash.upcoming.title')} loading={isLoading} error={isError} onRetry={refetch}>
      {data.length === 0 ? (
        <p className="muted dcard__empty">{t('dash.upcoming.empty')}</p>
      ) : (
        <ul className="dlist">
          {data.map((u) => (
            <li key={`${u.kind}-${u.surveyId}`} className="dlist__row dup">
              {u.kind === 'scheduled' ? <CalendarClock size={16} aria-hidden="true" /> : <Hourglass size={16} aria-hidden="true" />}
              <div className="dup__main">
                <Link to={`/anketler/${u.surveyId}`} className="dup__title">{u.title}</Link>
                <span className="muted dup__at">
                  <Badge tone={u.kind === 'scheduled' ? 'info' : 'warning'}>{t(`dash.upcoming.${u.kind}`)}</Badge>
                  <time dateTime={u.at}>{formatDateTime(u.at)}</time>
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </DashCard>
  );
}

/** Otomatik gönderim kuralı yoksa kart hiç görünmez */
export function AutomationCard() {
  const { t } = useTranslation('panel');
  const { data, isLoading, isError, refetch } = useAutomations();
  if (!isLoading && !isError && !data) return null;
  return (
    <DashCard
      title={t('dash.auto.title')}
      action={<Link to="/gonderimler/otomatik" className="link-btn">{t('dash.auto.open')}</Link>}
      loading={isLoading}
      error={isError}
      onRetry={refetch}
    >
      {data && (
        <>
          <p className="muted dcard__sub">{t('dash.auto.rules', { count: data.ruleCount })}</p>
          <dl className="dstats">
            <div><dt>{t('dash.auto.sent')}</dt><dd>{nf.format(data.sentLast7)}</dd></div>
            <div><dt>{t('dash.auto.rate')}</dt><dd>%{data.rateLast7}</dd></div>
            <div><dt>{t('dash.auto.followUps')}</dt><dd>{nf.format(data.followUps)}</dd></div>
          </dl>
        </>
      )}
    </DashCard>
  );
}

export function SystemCard() {
  const { t } = useTranslation('panel');
  const { data, isLoading, isError, refetch } = useSystem(true);
  return (
    <DashCard
      title={t('dash.system.title')}
      action={<Link to="/yoneticiler" className="link-btn">{t('dash.system.open')}</Link>}
      loading={isLoading}
      error={isError}
      onRetry={refetch}
    >
      {data && (
        <dl className="dstats">
          <div>
            <dt>{t('dash.system.sms')}</dt>
            <dd>
              {/* Sağlayıcı kesinleşene kadar bakiye bilinmiyor (Faz 4, K13) */}
              {data.smsBalance === null ? <span className="muted">{t('dash.system.smsUnknown')}</span> : t('dash.system.smsValue', { count: nf.format(data.smsBalance) })}
              {data.smsLow && <Badge tone="warning"><TriangleAlert size={12} aria-hidden="true" />{t('dash.system.smsLow')}</Badge>}
            </dd>
          </div>
          <div><dt>{t('dash.system.pending')}</dt><dd>{nf.format(data.pendingUsers)}</dd></div>
        </dl>
      )}
    </DashCard>
  );
}
