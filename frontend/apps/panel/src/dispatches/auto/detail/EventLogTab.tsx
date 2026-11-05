// Olay günlüğü: zaman · olay · müşteri (ad, maskeli telefon) · bayi · sonuç · atlama nedeni.
// Cevap içeriği YOKTUR; yalnız "Dolduruldu" ve (izin verdiyse) "Takip listesinde" etiketi görünür (K17-a).
import { useQuery } from '@tanstack/react-query';
import { automationsApi, type EventResult } from '@anket/api';
import { formatDateTime, useTranslation } from '@anket/i18n';
import { Badge, Button, Skeleton, type Tone } from '@anket/ui';
import { aqk } from '../queries';

const TONE: Record<EventResult, Tone> = { planned: 'info', sent: 'neutral', completed: 'success', skipped: 'neutral' };

export function EventLogTab({ ruleId }: { ruleId: string }) {
  const { t } = useTranslation('panel');
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: aqk.events(ruleId), queryFn: () => automationsApi.events(ruleId) });
  if (isLoading) return <Skeleton height={300} />;
  if (isError || !data) return <Button variant="secondary" onClick={() => refetch()}>{t('error.retry')}</Button>;
  if (!data.length) return <p className="muted">{t('auto.log.empty')}</p>;
  return (
    <div className="table-wrap wave-list rw-log">
      <table className="table table--compact">
        <thead>
          <tr>
            <th scope="col">{t('auto.log.at')}</th>
            <th scope="col">{t('auto.log.event')}</th>
            <th scope="col">{t('auto.log.customer')}</th>
            <th scope="col">{t('auto.log.dealer')}</th>
            <th scope="col">{t('auto.log.result')}</th>
          </tr>
        </thead>
        <tbody>
          {data.map((e) => (
            <tr key={e.id} className={e.result === 'skipped' ? 'is-skipped' : undefined}>
              <td className="table__num wdate">{formatDateTime(e.at)}</td>
              <td>{e.eventLabel}</td>
              <td>
                <div className="table__main">
                  <span>{e.customer}</span>
                  <span className="table__sub">{e.phoneMasked}</span>
                </div>
              </td>
              <td className="muted">{e.dealer}</td>
              <td>
                <div className="wstatus">
                  <Badge tone={TONE[e.result]}>{t(`auto.result.${e.result}`)}</Badge>
                  {e.skipReason && <span className="muted small">{t(`auto.skip.${e.skipReason}`)}</span>}
                  {e.followUp && <Badge tone="primary">{t('auto.log.followUp')}</Badge>}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
