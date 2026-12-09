// Anket raporu (tasarım 7.5.2, "/raporlar/:anketId?gonderim=&sekme="): Özet · Sorular · Kırılımlar · Yorumlar · Kişiler.
// Kişiler sekmesi yalnız isimli ankette ve "Kişi bazlı döküm" yetkisiyle görünür (sunucu canRespondents ile söyler).
// Kilitliyken (anonim, eşik altı) sekmeler yerine büyük eşik bandı; yalnız teslim sayıları görünür, tek bir sonuç bile görünmez.
// Gönderim seçimi ve sekme adres çubuğunda tutulur (sayfa yenilenince ve paylaşılınca aynı görünüm açılır).
import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { ArrowLeft, Inbox } from 'lucide-react';
import { ApiError, type ExportFormat } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, EmptyState, ErrorState, ForbiddenState, Skeleton } from '@anket/ui';
import { ThresholdBanner } from '../../components/ThresholdBanner';
import { useReportSummary } from '../queries';
import { ReportHead } from './ReportHead';
import { ReportAccessButton } from './ReportAccessButton';
import { BreakdownTab } from './breakdown/BreakdownTab';
import { CommentsTab } from './comments/CommentsTab';
import { ExportModal } from './export/ExportModal';
import { ExportReady } from './export/ExportReady';
import { PeopleTab } from './people/PeopleTab';
import { useExport } from './export/useExport';
import { kodSil } from '../sensitive/accessStore';
import { QuestionsTab } from './questions/QuestionsTab';
import { SummaryTab } from './summary/SummaryTab';
import '../../surveys/list/list.css';
import '../../dashboard/dashboard.css';
import '../reports.css';

type Tab = 'summary' | 'questions' | 'breakdown' | 'comments' | 'people';
const SLUG: Record<Tab, string> = { summary: 'ozet', questions: 'sorular', breakdown: 'kirilimlar', comments: 'yorumlar', people: 'kisiler' };
const FROM_SLUG = Object.fromEntries(Object.entries(SLUG).map(([k, v]) => [v, k])) as Record<string, Tab>;
const nf = new Intl.NumberFormat('tr-TR');

export function ReportPage() {
  const { t } = useTranslation('panel');
  const { id = '' } = useParams();
  const [sp, setSp] = useSearchParams();
  const waveId = sp.get('gonderim');
  const { data: r, isLoading, error, refetch } = useReportSummary(id, waveId);
  const [exportFmt, setExportFmt] = useState<ExportFormat | null>(null);
  const exporter = useExport();
  // Anket sayfasındaki karttan ?erisim=1 ile gelindi: erişim çekmecesi bir kez açılır, parametre silinir
  const [erisimAc] = useState(() => sp.get('erisim') === '1');
  useEffect(() => { if (sp.get('erisim')) set('erisim', null); }, []);
  // Sayfadan çıkınca burada girilen kod ham indirme için geçersiz olur (28 Kasım)
  useEffect(() => () => kodSil(id), [id]);

  // ?disa=excel: listeden "Excel'e aktar" ile gelindi → rapor yüklenince çıktı penceresi açılır (izin ve kilit kontrolüyle)
  useEffect(() => {
    if (!r || sp.get('disa') !== 'excel') return;
    if (r.canExport && !r.locked) setExportFmt('xlsx');
    set('disa', null);
  }, [r]);

  const set = (key: string, value: string | null) =>
    setSp((prev) => {
      const next = new URLSearchParams(prev);
      if (value) next.set(key, value);
      else next.delete(key);
      return next;
    }, { replace: true });

  const back = <Link to="/raporlar" className="back-link"><ArrowLeft size={16} aria-hidden="true" />{t('menu.reports')}</Link>;
  if (isLoading) return <>{back}<Skeleton height={36} width={360} /><div className="rkpis-skel">{[1, 2, 3, 4].map((i) => <Skeleton key={i} height={112} />)}</div><Skeleton height={260} /></>;
  if (error instanceof ApiError && error.status === 404) return <EmptyState title={t('reports.notFound')} text={t('reports.notFoundText')} action={back} />;
  if (error instanceof ApiError && error.status === 403) return <ForbiddenState title={t('forbidden.title')} action={back} />;
  if (error || !r) return <ErrorState title={t('reports.loadReportError')} action={<Button variant="secondary" onClick={() => refetch()}>{t('error.retry')}</Button>} />;

  const tabs: Tab[] = ['summary', 'questions', 'breakdown', ...(r.hasComments ? (['comments'] as Tab[]) : []), ...(r.canRespondents ? (['people'] as Tab[]) : [])];
  const tab = tabs.includes(FROM_SLUG[sp.get('sekme') ?? '']) ? FROM_SLUG[sp.get('sekme')!] : 'summary';
  // Metin sorusundan Yorumlar sekmesine o soru seçili geçilir
  const openComments = (qid: string) =>
    setSp((prev) => {
      const next = new URLSearchParams(prev);
      next.set('sekme', SLUG.comments);
      next.set('soru', qid);
      return next;
    });
  const empty = !r.locked && r.participation?.completed === 0;

  return (
    <>
      {back}
      <ReportHead r={r} onWave={(w) => set('gonderim', w)} onExport={setExportFmt}
        access={r.canManageAccess && <ReportAccessButton surveyId={id} autoOpen={erisimAc} />} />
      {sp.get('cikti') && <ExportReady jobId={sp.get('cikti')!} />}

      {r.locked ? (
        <section className="rlocked">
          <ThresholdBanner threshold={r.threshold}>
            <p>{t('reports.locked.notify')}</p>
          </ThresholdBanner>
          <dl className="rlocked__facts">
            <div><dt>{t('reports.locked.sent')}</dt><dd className="table__num">{nf.format(r.delivery.sent)}</dd></div>
            <div><dt>{t('reports.locked.delivered')}</dt><dd className="table__num">{nf.format(r.delivery.delivered)}</dd></div>
          </dl>
        </section>
      ) : empty ? (
        <EmptyState icon={Inbox} title={t('reports.noAnswers')} text={t('reports.meta.participation', { completed: 0, invited: nf.format(r.participation?.invited ?? 0) })} />
      ) : (
        <>
          <div className="stabs" role="tablist" aria-label={t('reports.tabsLabel')}>
            {tabs.map((k) => (
              <button key={k} type="button" role="tab" id={`rt-${k}`} aria-selected={tab === k} aria-controls="rt-panel"
                className={'stabs__tab' + (tab === k ? ' is-active' : '')} onClick={() => set('sekme', k === 'summary' ? null : SLUG[k])}>
                {t(`reports.tab.${k}`)}
              </button>
            ))}
          </div>
          <section id="rt-panel" role="tabpanel" aria-labelledby={`rt-${tab}`} className="rpanel">
            {tab === 'summary' && <SummaryTab r={r} />}
            {tab === 'questions' && <QuestionsTab r={r} onComments={openComments} />}
            {tab === 'breakdown' && <BreakdownTab key={r.waveId ?? 'all'} r={r} />}
            {tab === 'comments' && <CommentsTab key={r.waveId ?? 'all'} r={r} />}
            {tab === 'people' && <PeopleTab key={r.waveId ?? 'all'} r={r} />}
          </section>
        </>
      )}
      {exportFmt && <ExportModal r={r} format={exportFmt} start={exporter.start} onClose={() => setExportFmt(null)} />}
    </>
  );
}
