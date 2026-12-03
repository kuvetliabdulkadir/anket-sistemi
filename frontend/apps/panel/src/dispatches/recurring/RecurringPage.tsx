// Gönderimler → Tekrarlayan (Faz 6 / 6.7): sihirbazda "Tekrarla" ile açılan tanımlar.
// Liste: ad, anket, sıklık, durum (duraklatıldıysa sebebi), sıradaki dönem, dönem sayısı, son atlanan
// dönemin sebebi. /gonderimler/tekrarlayan/:id detay çekmecesini açar.
import { useNavigate, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Plus, Repeat } from 'lucide-react';
import { recurrencesApi, type Me, type Recurrence } from '@anket/api';
import { formatDateTime, useTranslation } from '@anket/i18n';
import { Badge, Button, EmptyState, ErrorState, Skeleton } from '@anket/ui';
import { can } from '../../auth';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { DispatchTabs } from '../auto/DispatchTabs';
import { RecurringDrawer } from './RecurringDrawer';
import '../../surveys/list/list.css';
import '../dispatches.css';

export const rqk = {
  all: ['recurrences'] as const,
  detail: (id: string) => ['recurrences', id] as const,
};

/** "Her ay", "Her 2 haftada bir" … */
export function useCadence() {
  const { t } = useTranslation('panel');
  return (r: Pick<Recurrence, 'cadence' | 'everyWeeks'>) => t(`rec.cadence.${r.cadence}`, { count: r.everyWeeks ?? 1 });
}

export function StatusBadge({ r }: { r: Pick<Recurrence, 'status' | 'pauseReason'> }) {
  const { t } = useTranslation('panel');
  if (r.status === 'active') return <Badge tone="success">{t('rec.status.active')}</Badge>;
  if (r.status === 'ended') return <Badge>{t('rec.status.ended')}</Badge>;
  return <Badge tone="warning">{t(`rec.paused.${r.pauseReason ?? 'manual'}`)}</Badge>;
}

export function RecurringPage({ me }: { me: Me }) {
  const { t } = useTranslation('panel');
  const { id } = useParams();
  const navigate = useNavigate();
  const wide = useMediaQuery('(min-width: 900px)');
  const cadence = useCadence();
  const q = useQuery({ queryKey: rqk.all, queryFn: recurrencesApi.list });
  const ac = (x: string) => navigate(`/gonderimler/tekrarlayan/${x}`);
  const newBtn = can(me, 'dispatch.send') ? (
    <Button icon={Plus} onClick={() => navigate('/gonderimler/yeni')}>{t('rec.new')}</Button>
  ) : null;
  const items = q.data ?? [];
  const sira = (r: Recurrence) => (r.nextRunAt ? formatDateTime(r.nextRunAt) : '—');
  const donem = (r: Recurrence) => (r.maxRuns ? `${r.runsDone} / ${r.maxRuns}` : String(r.runsDone));

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">{t('menu.dispatches')}</h1>
        {/* Liste boşken düğme yalnız boş ekranda görünür */}
        {!(!q.isLoading && !q.isError && items.length === 0) && newBtn}
      </div>
      <DispatchTabs me={me} />

      {q.isLoading ? (
        <div className="list-skeleton" aria-busy="true">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} height={56} />)}</div>
      ) : q.isError ? (
        <ErrorState title={t('rec.loadError')} action={<Button variant="secondary" onClick={() => q.refetch()}>{t('actions.retry', { ns: 'common' })}</Button>} />
      ) : items.length === 0 ? (
        <EmptyState icon={Repeat} title={t('rec.empty')} text={t('rec.emptyText')} action={newBtn} />
      ) : wide ? (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">{t('rec.col.name')}</th>
                <th scope="col">{t('rec.col.cadence')}</th>
                <th scope="col">{t('rec.col.status')}</th>
                <th scope="col">{t('rec.col.next')}</th>
                <th scope="col" className="num">{t('rec.col.periods')}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((r) => (
                <tr key={r.id} className={id === r.id ? 'is-selected' : undefined}>
                  <td>
                    <div className="table__main">
                      <button type="button" className="table__link link-btn" onClick={() => ac(r.id)}>{r.name}</button>
                      <span className="table__sub">
                        {r.survey.title}
                        {r.lastError && ` · ${t('rec.lastSkipped')}`}
                      </span>
                    </div>
                  </td>
                  <td>{cadence(r)}</td>
                  <td><StatusBadge r={r} /></td>
                  <td className="table__num">{sira(r)}</td>
                  <td className="num table__num">{donem(r)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <ul className="scards">
          {items.map((r) => (
            <li key={r.id} className="scard">
              <div className="scard__head">
                <button type="button" className="table__link link-btn" onClick={() => ac(r.id)}>{r.name}</button>
              </div>
              <div className="scard__badges"><StatusBadge r={r} /></div>
              <dl className="wcard__facts">
                <div><dt>{t('rec.col.cadence')}</dt><dd>{cadence(r)}</dd></div>
                <div><dt>{t('rec.col.next')}</dt><dd>{sira(r)}</dd></div>
                <div><dt>{t('rec.col.periods')}</dt><dd>{donem(r)}</dd></div>
              </dl>
            </li>
          ))}
        </ul>
      )}

      <RecurringDrawer id={id ?? null} onClose={() => navigate('/gonderimler/tekrarlayan')} />
    </>
  );
}
