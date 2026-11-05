// Yönetici detayının salt okunur sekmeleri: Alt yöneticiler (kısa yol), Anketler (sahiplik + "Anketleri devret" + devir geçmişi),
// Etkinlik (son işlem logları; yalnız meta veri, anket içeriği yok).
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowRightLeft, ClipboardList, History, Users } from 'lucide-react';
import { managersApi, type ManagerDetail } from '@anket/api';
import { formatDateTime, formatRelative, useTranslation } from '@anket/i18n';
import { Button, EmptyState, ErrorState, Skeleton } from '@anket/ui';
import { StatusBadge } from '../list/ManagerTable';
import { mqk } from '../queries';

export function ChildrenTab({ d }: { d: ManagerDetail }) {
  const { t } = useTranslation('admin');
  if (!d.children.length) return <EmptyState icon={Users} title={t('mgr.kids.empty')} />;
  return (
    <section className="ui-card detail-card">
      <p className="muted small">{t('mgr.kids.note')}</p>
      <ul className="mgr-list">
        {d.children.map((c) => (
          <li key={c.id}><Link className="table__link" to={`/yoneticiler/${c.id}`}>{c.name}</Link>{c.status !== 'active' && <StatusBadge status={c.status} />}</li>
        ))}
      </ul>
    </section>
  );
}

export function SurveysTab({ d, onTransfer }: { d: ManagerDetail; onTransfer: () => void }) {
  const { t } = useTranslation('admin');
  return (
    <div className="mgr-tab">
      <section className="ui-card detail-card">
        <h2 className="detail-card__title">{t('mgr.surveys.title')}</h2>
        {d.surveys.total ? (
          <div className="mgr-own">
            <ClipboardList size={18} aria-hidden="true" />
            <span>{t('mgr.surveys.count', { count: d.surveys.total, active: d.surveys.active })}</span>
            <span className="spacer" />
            <Button variant="secondary" icon={ArrowRightLeft} onClick={onTransfer}>{t('mgr.transfer.button')}</Button>
          </div>
        ) : <p className="muted">{t('mgr.surveys.none')}</p>}
        <p className="muted small detail-card__sub">{t('mgr.surveys.note')}</p>
      </section>
      <section className="ui-card detail-card">
        <h2 className="detail-card__title">{t('mgr.surveys.history')}</h2>
        {d.transfers.length ? (
          <ul className="phist">
            {d.transfers.map((x, i) => (
              <li key={i}>
                <span>{t('mgr.surveys.moved', { count: x.count, from: x.from, to: x.to })}</span>
                <span className="muted small">{formatDateTime(x.at)}</span>
              </li>
            ))}
          </ul>
        ) : <p className="muted">{t('mgr.surveys.noHistory')}</p>}
      </section>
    </div>
  );
}

export function ActivityTab({ id }: { id: string }) {
  const { t } = useTranslation('admin');
  const q = useQuery({ queryKey: mqk.activity(id), queryFn: () => managersApi.activity(id) });
  if (q.isLoading) return <Skeleton height={200} />;
  if (q.isError || !q.data) return <ErrorState title={t('mgr.loadError')} action={<Button variant="secondary" onClick={() => q.refetch()}>{t('mgr.retry')}</Button>} />;
  if (!q.data.length) return <EmptyState icon={History} title={t('mgr.activity.empty')} />;
  return (
    <section className="ui-card detail-card">
      <ul className="phist">
        {q.data.map((a, i) => (
          <li key={i}>
            <span>{t(`audit.action.${a.action}`)} · <strong>{a.target}</strong></span>
            <span className="muted small">{formatRelative(a.at)}</span>
          </li>
        ))}
      </ul>
      <p className="muted small detail-card__sub">{t('mgr.activity.note')}</p>
    </section>
  );
}
