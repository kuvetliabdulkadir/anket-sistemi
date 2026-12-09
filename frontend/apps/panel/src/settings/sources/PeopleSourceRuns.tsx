// "Son senkronlar": kişi/birim senkron geçmişi (son 20). Hatalı, atlanan ya da pasife alınan satırı olan
// çalışmada "Ayrıntı" ile satır satır sebepler açılır.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { peopleSourceApi } from '@anket/api';
import { formatDateTime, useTranslation } from '@anket/i18n';
import { Button, Skeleton } from '@anket/ui';
import { SettingsCard } from '../SettingsCard';

const KEY = ['settings', 'people-source', 'runs'] as const;
const OUTCOMES = ['error', 'skip', 'deactivate'];

function Issues({ runId, onClose }: { runId: string; onClose: () => void }) {
  const { t } = useTranslation('admin');
  const q = useQuery({ queryKey: [...KEY, runId, 'issues'], queryFn: () => peopleSourceApi.issues(runId) });
  const items = q.data?.items ?? [];
  return (
    <div className="pform">
      <h3 className="setcard__title">{t('set.src.runs.issuesTitle')}</h3>
      {q.isLoading && <Skeleton height={60} />}
      {q.data && !items.length && <p className="muted small">{t('set.src.runs.issuesEmpty')}</p>}
      {items.length > 0 && (
        <div className="table-wrap">
          <table className="table table--compact">
            <thead><tr><th>{t('set.src.runs.row')}</th><th>{t('set.src.runs.name')}</th><th>{t('set.src.runs.outcome')}</th><th>{t('set.src.runs.reason')}</th></tr></thead>
            <tbody>
              {items.map((x, i) => (
                <tr key={i}>
                  <td className="table__num">{x.rowNo}</td>
                  <td>{x.name}</td>
                  <td>{x.outcome && OUTCOMES.includes(x.outcome) ? t(`set.src.runs.oc.${x.outcome}`) : '—'}</td>
                  <td>{x.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="setbtns"><Button variant="ghost" size="sm" onClick={onClose}>{t('set.src.runs.close')}</Button></div>
    </div>
  );
}

export function PeopleSourceRuns() {
  const { t } = useTranslation('admin');
  const q = useQuery({ queryKey: KEY, queryFn: peopleSourceApi.runs });
  const [open, setOpen] = useState<string | null>(null);
  const items = q.data?.items ?? [];
  const state = (s: string) => t(s === 'applied' || s === 'ready' ? `set.src.runs.${s}` : 'set.src.runs.other');

  return (
    <SettingsCard title={t('set.src.runs.title')} desc={t('set.src.runs.desc')} loading={q.isLoading}>
      {!items.length ? <p className="muted small">{t('set.src.runs.empty')}</p> : (
        <div className="table-wrap">
          <table className="table table--compact">
            <thead>
              <tr>
                <th>{t('set.src.runs.at')}</th><th>{t('set.src.runs.entity')}</th><th>{t('set.src.runs.state')}</th>
                <th className="num">{t('set.src.runs.added')}</th><th className="num">{t('set.src.runs.updated')}</th><th className="num">{t('set.src.runs.skipped')}</th>
                <th className="num">{t('set.src.runs.deactivated')}</th><th className="num">{t('set.src.runs.errors')}</th><th />
              </tr>
            </thead>
            <tbody>
              {items.map((r) => (
                <tr key={r.id}>
                  <td>{formatDateTime(r.at)}</td>
                  <td>{t(r.entity === 'people' ? 'set.src.runs.people' : 'set.src.runs.units')}</td>
                  <td>{state(r.state)}</td>
                  <td className="num">{r.added}</td><td className="num">{r.updated}</td><td className="num">{r.skipped}</td>
                  <td className="num">{r.deactivated}</td><td className="num">{r.errors}</td>
                  <td>{(r.errors > 0 || r.skipped > 0 || r.deactivated > 0) && <Button variant="ghost" size="sm" onClick={() => setOpen(open === r.id ? null : r.id)}>{t('set.src.runs.detail')}</Button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && <Issues runId={open} onClose={() => setOpen(null)} />}
    </SettingsCard>
  );
}
