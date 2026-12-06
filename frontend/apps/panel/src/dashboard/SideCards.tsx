// Genel Bakış'ın küçük kartları: Yaklaşan, Otomatik gönderimler, Sistem (yalnız admin).
import { Link } from 'react-router';
import { CalendarClock, ChevronRight, CircleAlert, Hourglass, TriangleAlert } from 'lucide-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { dashboardApi, type ChannelHealth, type SchedulerHealth } from '@anket/api';
import { formatDateTime, formatRelative, useTranslation } from '@anket/i18n';
import { Badge, Button } from '@anket/ui';
import { DashCard } from './DashCard';
import { dk, useAutomations, useSystem, useUpcoming } from './queries';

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

type Ton = 'success' | 'neutral' | 'info' | 'warning' | 'error';
const KANAL_TON: Record<ChannelHealth['state'], Ton> = { connected: 'success', test: 'neutral', env: 'success', off: 'neutral', none: 'warning' };
// Kapalı zamanlayıcıda planlı gönderim başlamaz, SMS gitmez: kırmızı
const TUR_TON: Record<SchedulerHealth['state'], Ton> = { ok: 'success', waiting: 'info', late: 'error', error: 'error', off: 'error' };
// Satıra tıklayınca ilgili ayar / liste
const KANAL_ADRES: Record<ChannelHealth['channel'], string> = { sms: '/ayarlar/sms', whatsapp: '/ayarlar/whatsapp', email: '/ayarlar/e-posta' };

/** Satır etiketi: bağlantı varsa bütün satır tıklanır (.dstats__go, CSS ile satıra yayılır). */
function Etiket({ to, children }: { to?: string; children: string }) {
  return <dt>{to ? <Link to={to} className="dstats__go">{children}<ChevronRight size={14} aria-hidden="true" /></Link> : children}</dt>;
}

/** Süper yönetici: SMS bakiyesi, kanal bağlantıları, zamanlayıcı, 2FA'sız ve yetki bekleyen yönetici. */
export function SystemCard() {
  const { t } = useTranslation('panel');
  const { data, isLoading, isError, refetch } = useSystem(true);
  const qc = useQueryClient();
  // Başarısız işleri yeniden kuyruğa al; sayaç sıfırlanınca satır kendiliğinden kaybolur
  const retry = useMutation({
    mutationFn: dashboardApi.retryFailed,
    onSuccess: () => qc.invalidateQueries({ queryKey: [...dk, 'system'] }),
  });
  const failedTotal = data ? data.failedJobs.triggers + data.failedJobs.portal : 0;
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
            <Etiket to="/ayarlar/sms">{t('dash.system.sms')}</Etiket>
            <dd>
              {/* Sağlayıcı kesinleşene kadar bakiye bilinmiyor (Faz 4, K13) */}
              {data.smsBalance === null ? <span className="muted">{t('dash.system.smsUnknown')}</span> : t('dash.system.smsValue', { count: nf.format(data.smsBalance) })}
              {data.smsLow && <Badge tone="warning"><TriangleAlert size={12} aria-hidden="true" />{t('dash.system.smsLow')}</Badge>}
            </dd>
          </div>
          {data.channels.map((c) => (
            <div key={c.channel}>
              <Etiket to={KANAL_ADRES[c.channel]}>{t(`dash.system.channel.${c.channel}`)}</Etiket>
              <dd>
                <Badge tone={KANAL_TON[c.state]}>{t(`dash.system.state.${c.state}`)}</Badge>
                {c.lastErrorCode && (
                  <span title={c.lastErrorCode}><Badge tone="error"><CircleAlert size={12} aria-hidden="true" />{t('dash.system.lastError')}</Badge></span>
                )}
                {/* WhatsApp webhook: Meta'dan son bildirim; hiç gelmediyse adres Meta'da eksik ya da kapalı */}
                {c.webhook && (
                  <span className="muted small">
                    {c.webhook.lastAt ? t('dash.system.hookLast', { when: formatRelative(c.webhook.lastAt) }) : t('dash.system.hookNever')}
                  </span>
                )}
              </dd>
            </div>
          ))}
          <div>
            <Etiket>{t('dash.system.scheduler')}</Etiket>
            <dd title={data.scheduler.lastError ?? undefined}>
              <Badge tone={TUR_TON[data.scheduler.state]}>{t(`dash.system.sched.${data.scheduler.state}`)}</Badge>
              {data.scheduler.lastRunAt && <span className="muted small">{t('dash.system.lastRun', { date: formatDateTime(data.scheduler.lastRunAt) })}</span>}
            </dd>
          </div>
          <div>
            <Etiket to="/yoneticiler?iki-asama=yok">{t('dash.system.no2fa')}</Etiket>
            <dd>{nf.format(data.no2fa)}{data.no2fa > 0 && <TriangleAlert size={14} aria-hidden="true" className="dstats__warn" />}</dd>
          </div>
          <div><Etiket to="/yoneticiler/bekleyen">{t('dash.system.pending')}</Etiket><dd>{nf.format(data.pendingUsers)}</dd></div>
          {failedTotal > 0 && (
            <div>
              <Etiket>{t('dash.system.failedJobs')}</Etiket>
              <dd>
                {nf.format(failedTotal)}<TriangleAlert size={14} aria-hidden="true" className="dstats__warn" />
                <Button size="sm" variant="secondary" loading={retry.isPending} onClick={() => retry.mutate()}>{t('dash.system.retryFailed')}</Button>
              </dd>
            </div>
          )}
        </dl>
      )}
    </DashCard>
  );
}
