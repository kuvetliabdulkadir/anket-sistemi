// Otomatik gönderimler listesi (tasarım 7.4.4, "/gonderimler/otomatik"): kural adı, anket, tetikleyici, kapsam,
// durum, son 7 gün (olay / gönderilen / atlanan), katılım oranı, ⋯ (Düzenle, Duraklat/Devam, Kopyala, Rapor).
// Olay kaynağı (şirket sistemi) bağlı değilse üstte bilgi bandı.
import { Link, useNavigate } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Copy, Info, Pause, Pencil, Play, Plus, Workflow } from 'lucide-react';
import { ApiError, automationsApi, type Me, type RuleStatus, type RuleSummary } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Badge, Button, EmptyState, ErrorState, Skeleton, type Tone } from '@anket/ui';
import { Menu, type MenuItem } from '../../surveys/editor/Menu';
import { useToast } from '../../toast';
import { DispatchTabs } from './DispatchTabs';
import { aqk, useAutoMeta, useRules } from './queries';
import '../../surveys/list/list.css';
import '../dispatches.css';
import './auto.css';

const TONE: Record<RuleStatus, Tone> = { active: 'success', paused: 'warning', draft: 'neutral' };

export function RuleStatusBadge({ status }: { status: RuleStatus }) {
  const { t } = useTranslation('panel');
  return <Badge tone={TONE[status]}>{t(`auto.status.${status}`)}</Badge>;
}

export function AutoListPage({ me }: { me: Me }) {
  const { t } = useTranslation('panel');
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const meta = useAutoMeta();
  const { data = [], isLoading, isError, refetch } = useRules();

  const act = useMutation({
    mutationFn: async ({ r, kind }: { r: RuleSummary; kind: 'pause' | 'resume' | 'duplicate' }) => {
      if (kind === 'duplicate') await automationsApi.duplicate(r.id);
      else await automationsApi[kind](r.id);
    },
    onSuccess: (_d, { kind }) => {
      toast(t(`auto.toast.${kind}`));
      qc.invalidateQueries({ queryKey: aqk.all });
    },
    // Sürdürmede kanal izni eksikse sebep söylenir
    onError: (e) => toast(t(e instanceof ApiError && e.code === 'CHANNEL_NOT_ALLOWED' ? 'auto.err.channelNotAllowed' : 'surveys.toast.error')),
  });

  const items = (r: RuleSummary): MenuItem[] => {
    const list: MenuItem[] = [{ label: t('auto.actions.edit'), icon: Pencil, onSelect: () => navigate(`/gonderimler/otomatik/${r.id}/duzenle`) }];
    // İşlem sürerken menü öğeleri kilitli: arka arkaya basınca çift kopya açılmasın
    const busy = act.isPending;
    if (r.status === 'active') list.push({ label: t('auto.actions.pause'), icon: Pause, disabled: busy, onSelect: () => act.mutate({ r, kind: 'pause' }) });
    if (r.status === 'paused') list.push({ label: t('auto.actions.resume'), icon: Play, disabled: busy, onSelect: () => act.mutate({ r, kind: 'resume' }) });
    list.push({ label: t('auto.actions.duplicate'), icon: Copy, disabled: busy, onSelect: () => act.mutate({ r, kind: 'duplicate' }) });
    return list;
  };

  const newBtn = <Link to="/gonderimler/otomatik/yeni"><Button icon={Plus}>{t('auto.new')}</Button></Link>;

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">{t('menu.dispatches')}</h1>
        {/* Liste boşken düğme yalnız boş ekranda görünür */}
        {!(!isLoading && !isError && data.length === 0) && newBtn}
      </div>
      <DispatchTabs me={me} />
      {meta.data && !meta.data.eventSourceConnected && (
        <p className="wave-band is-info auto-band"><Info size={16} aria-hidden="true" />{t('auto.noSource')}</p>
      )}

      {isLoading ? (
        <div className="list-skeleton">{[0, 1, 2].map((i) => <Skeleton key={i} height={56} />)}</div>
      ) : isError ? (
        <ErrorState title={t('auto.loadError')} action={<Button variant="secondary" onClick={() => refetch()}>{t('error.retry')}</Button>} />
      ) : data.length === 0 ? (
        <EmptyState icon={Workflow} title={t('auto.emptyTitle')} text={t('auto.emptyText')} action={newBtn} />
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">{t('auto.col.name')}</th>
                <th scope="col">{t('auto.col.trigger')}</th>
                <th scope="col">{t('auto.col.scope')}</th>
                <th scope="col">{t('auto.col.status')}</th>
                <th scope="col" className="num">{t('auto.col.last7')}</th>
                <th scope="col" className="num">{t('auto.col.rate')}</th>
                <th scope="col"><span className="sr-only">{t('surveys.colActions')}</span></th>
              </tr>
            </thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.id}>
                  <td>
                    <div className="table__main">
                      <Link to={`/gonderimler/otomatik/${r.id}`} className="table__link">{r.name}</Link>
                      <span className="table__sub">{r.surveyTitle}</span>
                    </div>
                  </td>
                  <td><Badge tone="info">{r.eventLabel}</Badge></td>
                  <td className="muted">{r.scopeLabel}</td>
                  <td><RuleStatusBadge status={r.status} /></td>
                  <td className="num table__num" title={t('auto.last7Hint')}>
                    {r.last7.events} / {r.last7.sent} / <span className="muted">{r.last7.skipped}</span>
                  </td>
                  <td className="num table__num">{r.rate === null ? '—' : `%${r.rate}`}</td>
                  <td className="table__actions">
                    <Menu label={t('surveys.actions.menu', { title: r.name })} items={items(r)} backLabel={t('surveys.actions.back')} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
