// Katılım eğilimi kartı (tasarım 7.1): kapsam (tüm anketlerim / otomatik / tek anket), zaman birimi
// (haftalık / aylık; günlük yok), grafik ↔ tablo. Dönem üstteki dönem seçicisinden gelir.
// Kilitli anket seçicide görünür ama seçilemez; grafik yalnız katılım sayısı/oranı gösterir, cevap içeriği yok.
import { Select } from '../../components/Select';
import { useState } from 'react';
import { TrendingUp } from 'lucide-react';
import type { DashPeriod, TrendScope, TrendUnit } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { EmptyState } from '@anket/ui';
import { DashCard } from '../DashCard';
import { useAutomations, useTrend, useTrendOptions } from '../queries';
import { TrendCharts } from './TrendCharts';
import { TrendTable } from './TrendTable';

const nf = new Intl.NumberFormat('tr-TR');

export function TrendCard({ period }: { period: DashPeriod }) {
  const { t } = useTranslation('panel');
  const [scope, setScope] = useState<TrendScope>('all');
  const [unit, setUnit] = useState<TrendUnit>('week');
  const [asTable, setAsTable] = useState(false);
  const { data, isLoading, isError, refetch } = useTrend(period, scope, unit);
  const { data: options = [] } = useTrendOptions();
  const { data: auto } = useAutomations();

  const points = data?.points ?? [];
  const sent = points.reduce((n, p) => n + p.sent, 0);
  const completed = points.reduce((n, p) => n + p.completed, 0);

  const controls = (
    <div className="trend__controls">
      <Select className="ui-input trend__scope" aria-label={t('dash.trend.scope')} value={scope} onChange={(e) => setScope(e.target.value)}>
        <option value="all">{t('dash.trend.all')}</option>
        {auto && <option value="automations">{t('dash.trend.automations')}</option>}
        {options.map((o) => (
          <option key={o.id} value={o.id} disabled={o.locked}>
            {o.locked ? t('dash.trend.lockedOption', { title: o.title }) : o.title}
          </option>
        ))}
      </Select>
      <div className="seg" role="group" aria-label={t('dash.trend.unit')}>
        {(['week', 'month'] as TrendUnit[]).map((u) => (
          <button key={u} type="button" className={'seg__btn' + (unit === u ? ' is-active' : '')} aria-pressed={unit === u} onClick={() => setUnit(u)}>
            {t(`dash.trend.${u}`)}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <DashCard title={t('dash.trend.title')} action={controls} loading={isLoading} error={isError} onRetry={refetch} skeletonHeight={300} className="trend">
      {sent === 0 ? (
        <EmptyState icon={TrendingUp} title={t('dash.trend.empty')} />
      ) : (
        <>
          {/* Ekran okuyucu için grafiğin özeti; ayrıntı "Tablo olarak gör"de */}
          <p className="sr-only">{t('dash.trend.summary', { sent: nf.format(sent), completed: nf.format(completed) })}</p>
          {asTable ? <TrendTable points={points} unit={unit} /> : <TrendCharts points={points} unit={unit} threshold={data?.threshold ?? null} />}
          <div className="trend__foot">
            <span className="muted">{t('dash.trend.note')}</span>
            <button type="button" className="link-btn" onClick={() => setAsTable((v) => !v)}>
              {asTable ? t('dash.trend.chartView') : t('dash.trend.tableView')}
            </button>
          </div>
        </>
      )}
    </DashCard>
  );
}
