// Teslim ve katılım: dönem seçici (Bu hafta / Bu ay), teslim hunisi, katılım oranı, cevaplayan müşteriler.
// İsimli kuralda kimin cevapladığı görünür, cevap içeriği görünmez (K17). Anonim kuralda yanıtlayan ve
// katılım verilmez (tek kişilik gönderimde kimliği verirdi); yanıtlar raporda eşikle görünür.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { automationsApi, type StatsPeriod } from '@anket/api';
import { formatDateTime, useTranslation } from '@anket/i18n';
import { Skeleton } from '@anket/ui';
import { DashCard } from '../../../dashboard/DashCard';
import { FunnelCard } from '../../detail/FunnelCard';
import { aqk } from '../queries';

export function StatsTab({ ruleId, anonymous = false }: { ruleId: string; anonymous?: boolean }) {
  const { t } = useTranslation('panel');
  const [period, setPeriod] = useState<StatsPeriod>('week');
  const { data, isLoading } = useQuery({ queryKey: aqk.stats(ruleId, period), queryFn: () => automationsApi.stats(ruleId, period), placeholderData: (p) => p });
  const rate = data && data.sent ? Math.round((data.completed / data.sent) * 100) : null;

  return (
    <div className="rw-stats">
      <div className="seg" role="group" aria-label={t('auto.stats.period')}>
        {(['week', 'month'] as StatsPeriod[]).map((p) => (
          <button key={p} type="button" className={'seg__btn' + (period === p ? ' is-active' : '')} aria-pressed={period === p} onClick={() => setPeriod(p)}>
            {t(`auto.stats.${p}`)}
          </button>
        ))}
      </div>
      {isLoading || !data ? (
        <Skeleton height={240} />
      ) : (
        <div className="wave-grid">
          <div className="dash-grid__col">
            <FunnelCard d={data.delivery} status="completed" total={data.delivery.queued + data.delivery.sent + data.delivery.delivered + data.delivery.failed} />
            <DashCard title={anonymous ? t('auto.stats.anonTitle') : t('auto.stats.responders', { count: data.responders.length })}>
              {anonymous ? (
                <p className="muted dcard__empty">{t('auto.stats.anonText')}</p>
              ) : data.responders.length === 0 ? (
                <p className="muted dcard__empty">{t('auto.stats.noResponders')}</p>
              ) : (
                <ul className="dlist wave-list">
                  {data.responders.map((r, i) => (
                    <li key={i} className="dlist__row rw-resp">
                      <span>{r.name}</span>
                      <span className="muted small">{r.dealer} · {formatDateTime(r.at)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </DashCard>
          </div>
          {!anonymous && <div className="dash-grid__col">
            <DashCard title={t('auto.stats.participation')}>
              <p className="wave-part">
                <strong className="table__num">{t('wave.part.value', { completed: data.completed, total: data.sent })}</strong>
                {rate !== null && <span className="muted">%{rate}</span>}
              </p>
              {rate !== null && <span className="part__bar" aria-hidden="true"><span style={{ width: `${rate}%` }} /></span>}
            </DashCard>
          </div>}
        </div>
      )}
    </div>
  );
}
