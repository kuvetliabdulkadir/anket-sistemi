// Katılım eğilimi (Recharts): tek seri ALAN grafiği — katılım oranı (%) zaman içinde.
//   Tek ölçek (0–100), yumuşak altın degrade dolgu. Hacim (gönderilen/tamamlanan) KPI kartlarında
//   ve ipucunda/tabloda; grafik yalnız oranın gidişatını gösterir (sade, tek bakışta okunur).
import {
  Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis,
  type TooltipContentProps,
} from 'recharts';
import type { NameType, ValueType } from 'recharts/types/component/DefaultTooltipContent';
import type { TrendPoint, TrendUnit } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { axisLabel, longLabel, useChartColors } from './format';

const nf = new Intl.NumberFormat('tr-TR');

interface Props {
  points: TrendPoint[];
  unit: TrendUnit;
  threshold: number | null; // artık grafikte kullanılmıyor (oran grafiği); tablo/KPI'da hacim var
}

export function TrendCharts({ points, unit }: Props) {
  const { t } = useTranslation('panel');
  const c = useChartColors();
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)');
  const narrow = useMediaQuery('(max-width: 639px)');

  // Telefonda yatay kaydırma olmasın: son 8 dönem
  const data = (narrow ? points.slice(-8) : points).map((p) => ({ ...p, x: axisLabel(p.start, unit) }));
  const axis = { stroke: c.grid, tick: { fill: c.text, fontSize: 12 }, tickLine: false };

  const tip = ({ active, payload }: TooltipContentProps<ValueType, NameType>) => {
    const p = active ? (payload?.[0]?.payload as (typeof data)[number] | undefined) : undefined;
    if (!p) return null;
    return (
      <div className="ctip">
        <strong>{longLabel(p.start, unit)}</strong>
        <span>{t('dash.trend.rate')}: {p.rate === null ? t('dash.trend.noInvite') : `%${p.rate}`}</span>
        <span>{t('dash.trend.completed')}: {nf.format(p.completed)}</span>
        <span>{t('dash.trend.sent')}: {nf.format(p.sent)}</span>
      </div>
    );
  };

  return (
    <div className="trend__charts">
      <p className="trend__axis-title">{t('dash.trend.rate')}</p>
      <div aria-hidden="true">
        <ResponsiveContainer width="100%" height={240}>
          <AreaChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
            <defs>
              <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={c.line} stopOpacity={0.32} />
                <stop offset="100%" stopColor={c.line} stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke={c.grid} vertical={false} />
            <XAxis dataKey="x" {...axis} interval="preserveStartEnd" minTickGap={16} padding={{ left: 12, right: 12 }} />
            <YAxis {...axis} axisLine={false} width={44} domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickFormatter={(v) => `%${v}`} />
            <Tooltip content={tip} cursor={{ stroke: c.text, strokeWidth: 1, strokeDasharray: '4 4' }} />
            <Area
              type="monotone"
              dataKey="rate"
              stroke={c.line}
              strokeWidth={2.5}
              fill="url(#trendFill)"
              connectNulls={false}
              dot={{ r: 3.5, fill: c.line, stroke: c.surface, strokeWidth: 2 }}
              activeDot={{ r: 6, fill: c.line, stroke: c.surface, strokeWidth: 2 }}
              isAnimationActive={!reduced}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      {/* Ekran okuyucu için metin özeti */}
      <p className="sr-only">{data.map((p) => `${p.x}: ${p.rate === null ? t('dash.trend.noInvite') : `%${p.rate}`}`).join(', ')}</p>
    </div>
  );
}
