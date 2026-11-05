// Hatırlatmalar (yalnız isimli gönderim, K11): gönderilmiş ve planlı hatırlatmaların zaman çizelgesi.
import { BellRing, Clock } from 'lucide-react';
import type { WaveDetail } from '@anket/api';
import { formatDateTime, useTranslation } from '@anket/i18n';
import { DashCard } from '../../dashboard/DashCard';

export function RemindersCard({ w }: { w: WaveDetail }) {
  const { t } = useTranslation('panel');
  if (w.privacy !== 'named') return null;
  return (
    <DashCard title={t('wave.rem.title')}>
      {!w.reminder && w.reminders.length === 0 ? (
        <p className="muted dcard__empty">{t('wave.rem.none')}</p>
      ) : (
        <>
          {w.reminder && <p className="muted small">{t('wave.rem.rule', { every: w.reminder.everyDays, count: w.reminder.maxCount })}</p>}
          <ol className="wave-timeline">
            {w.reminders.map((r, i) => (
              <li key={i} className={`wave-timeline__item is-${r.status}`}>
                {r.status === 'sent' ? <BellRing size={16} aria-hidden="true" /> : <Clock size={16} aria-hidden="true" />}
                <span className="table__num">{formatDateTime(r.at)}</span>
                <span className="muted">{r.status === 'sent' ? t('wave.rem.sent', { count: r.count ?? 0 }) : t('wave.rem.planned')}</span>
              </li>
            ))}
          </ol>
        </>
      )}
    </DashCard>
  );
}
