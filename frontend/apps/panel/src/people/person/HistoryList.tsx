// Kişinin "Geçmiş" sekmesi: kimlik alanlarındaki her değişiklik (eski → yeni, kim, ne zaman, gerekçe) (7.6.4-6).
import { History } from 'lucide-react';
import { formatDateTime, useTranslation } from '@anket/i18n';
import { EmptyState, Skeleton } from '@anket/ui';
import { usePersonHistory } from '../queries';

export function HistoryList({ id }: { id: string }) {
  const { t } = useTranslation('panel');
  const { data, isLoading } = usePersonHistory(id, true);
  if (isLoading) return <Skeleton height={160} />;
  if (!data?.length) return <EmptyState icon={History} title={t('people.history.empty')} text={t('people.history.emptyText')} />;
  return (
    <ol className="phist">
      {data.map((h, i) => (
        <li key={i}>
          <span className="muted small">{formatDateTime(h.at)} · {h.by}</span>
          <span><strong>{h.field}:</strong> {h.from || '—'} → {h.to || '—'}</span>
          {h.reason && <span className="muted small">{t('people.history.reason', { reason: h.reason })}</span>}
        </li>
      ))}
    </ol>
  );
}
