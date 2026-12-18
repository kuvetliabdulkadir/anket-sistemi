// Otomatik kural detayı (tasarım 7.4.4, "/gonderimler/otomatik/:id"): Genel · Olay günlüğü · Teslim ve katılım ·
// Takip listesi (yalnız "Müşteri takibi" yetkisiyle). Duraklat/Devam (duraklatılınca yeni olay davet oluşturmaz),
// Düzenle, Test olayı, sahte API'de "Örnek satış olayı gönder". "Rapor" anketin rapor sayfasına gider.
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, BarChart3, FlaskConical, Pause, Pencil, Play, Zap } from 'lucide-react';
import { ApiError, automationsApi } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, EmptyState, ErrorState, Skeleton } from '@anket/ui';
import { Note } from '../../../components/formBits';
import { API_MODE } from '../../../config';
import { ConfirmDialog } from '../../../surveys/list/ActionDialogs';
import { useToast } from '../../../toast';
import { RuleStatusBadge } from '../AutoListPage';
import { PauseInfo } from '../PauseInfo';
import { aqk, useAutoMeta, useRule } from '../queries';
import { StepRuleSummary } from '../wizard/StepsMessage';
import { EventLogTab } from './EventLogTab';
import { FollowUpTab } from './FollowUpTab';
import { StatsTab } from './StatsTab';
import '../../../surveys/list/list.css';
import '../../../dashboard/dashboard.css';
import '../../dispatches.css';
import '../../detail/detail.css';
import '../../wizard/wizard.css';
import '../auto.css';

type Tab = 'general' | 'log' | 'stats' | 'follow';

export function RuleDetailPage() {
  const { t } = useTranslation('panel');
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const meta = useAutoMeta();
  const { data: r, isLoading, error, refetch } = useRule(id);
  const [tab, setTab] = useState<Tab>('general');
  const [confirmPause, setConfirmPause] = useState(false);

  const act = useMutation({
    mutationFn: async (kind: 'pause' | 'resume' | 'test' | 'demo') => {
      if (kind === 'pause') await automationsApi.pause(id);
      else if (kind === 'resume') await automationsApi.resume(id);
      else if (kind === 'test') await automationsApi.sendTestEvent(id);
      else await automationsApi.demoEvent(id);
    },
    onSuccess: (_d, kind) => {
      toast(t(`auto.toast.${kind}`));
      setConfirmPause(false);
      qc.invalidateQueries({ queryKey: aqk.all });
      if (kind === 'demo') setTab('log');
    },
    // Sürdürmede kanal izni eksikse sebep söylenir
    onError: (e) =>
      toast(
        t(
          e instanceof ApiError && e.code === 'CHANNEL_NOT_ALLOWED'
            ? 'auto.err.channelNotAllowed'
            : 'surveys.toast.error',
        ),
      ),
  });

  const back = <Link to="/gonderimler/otomatik" className="back-link"><ArrowLeft size={16} aria-hidden="true" />{t('auto.tabRules')}</Link>;
  if (isLoading || !meta.data) return <>{back}<Skeleton height={36} width={320} /><Skeleton height={240} /></>;
  if (error instanceof ApiError && error.status === 404) return <EmptyState title={t('auto.notFound')} action={back} />;
  if (error || !r) return <ErrorState title={t('auto.loadError')} action={<Button variant="secondary" onClick={() => refetch()}>{t('error.retry')}</Button>} />;

  const tabs: Tab[] = ['general', 'log', 'stats', ...(meta.data.canFollowUp && r.config.followUp.enabled ? (['follow'] as Tab[]) : [])];

  return (
    <>
      {back}
      <div className="page-head wave-head">
        <div className="wave-head__main">
          <h1 className="page-title">{r.name}</h1>
          <div className="wstatus">
            <RuleStatusBadge status={r.status} />
            <span className="muted small">{r.eventLabel} · {r.scopeLabel}</span>
            {r.surveyId && <Link className="link-btn small" to={`/anketler/${r.surveyId}`}>{r.surveyTitle}</Link>}
          </div>
        </div>
        <div className="wave-head__acts">
          {API_MODE === 'mock' && r.status !== 'draft' && <Button variant="secondary" icon={Zap} loading={act.isPending && act.variables === 'demo'} onClick={() => act.mutate('demo')}>{t('auto.demoEvent')}</Button>}
          <Button variant="secondary" icon={FlaskConical} loading={act.isPending && act.variables === 'test'} onClick={() => act.mutate('test')}>{t('auto.testEvent')}</Button>
          <Button variant="secondary" icon={Pencil} onClick={() => navigate(`/gonderimler/otomatik/${r.id}/duzenle`)}>{t('auto.actions.edit')}</Button>
          {r.status === 'active' && <Button variant="ghost" icon={Pause} onClick={() => setConfirmPause(true)}>{t('auto.actions.pause')}</Button>}
          {r.status === 'paused' && <Button icon={Play} loading={act.isPending} onClick={() => act.mutate('resume')}>{t('auto.actions.resume')}</Button>}
        </div>
      </div>

      {r.conflict && <Note tone="warn">{t('auto.conflict')}</Note>}
      {r.status === 'paused' && (
        <div className="wave-band rule-pause">
          <Pause size={16} aria-hidden="true" />
          <span>{t('auto.pausedBand')} <PauseInfo pause={r.pause} /></span>
          <Button size="sm" icon={Play} loading={act.isPending && act.variables === 'resume'} onClick={() => act.mutate('resume')}>{t('auto.actions.resume')}</Button>
        </div>
      )}

      <div className="stabs" role="tablist" aria-label={t('auto.detailTabs')}>
        {tabs.map((k) => (
          <button key={k} type="button" role="tab" id={`rtab-${k}`} aria-selected={tab === k} aria-controls="rpanel"
            className={'stabs__tab' + (tab === k ? ' is-active' : '')} onClick={() => setTab(k)}>
            {t(`auto.tab.${k}`)}
          </button>
        ))}
        <span className="spacer" />
        {r.surveyId && (
          <Link className="stabs__tab" to={`/raporlar/${r.surveyId}`}>
            <BarChart3 size={14} aria-hidden="true" />{t('auto.tab.report')}
          </Link>
        )}
      </div>

      <section id="rpanel" role="tabpanel" aria-labelledby={`rtab-${tab}`} className="rw-panel">
        {tab === 'general' && <StepRuleSummary c={r.config} meta={meta.data} surveyTitle={r.surveyTitle} anonymous={r.privacy === 'anonymous'} />}
        {tab === 'log' && <EventLogTab ruleId={r.id} />}
        {tab === 'stats' && <StatsTab ruleId={r.id} anonymous={r.privacy === 'anonymous'} />}
        {tab === 'follow' && <FollowUpTab ruleId={r.id} />}
      </section>

      <ConfirmDialog open={confirmPause} title={t('auto.confirm.pauseTitle')} text={t('auto.confirm.pauseText')} okLabel={t('auto.actions.pause')}
        busy={act.isPending} onOk={() => act.mutate('pause')} onClose={() => setConfirmPause(false)} />
    </>
  );
}
