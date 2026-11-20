// Özet: dönem dönem puan çizgisi (Faz 6 / 6.8). Aynı anketin gönderimleri (tekrarlayan ankette dönemler)
// sırayla; puan ölçek ortalaması, ölçek sorusu yoksa NPS. Eşik altı dönemde nokta yok (çizgi kopar).
// Sunucu anonimde bir dönem bile eşik altıysa hiç göndermez (toplamdan farkla bulunmasın) → kart çıkmaz.
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipContentProps } from 'recharts';
import type { NameType, ValueType } from 'recharts/types/component/DefaultTooltipContent';
import type { ReportSummary } from '@anket/api';
import { formatDate, useTranslation } from '@anket/i18n';
import { DashCard } from '../../../dashboard/DashCard';
import { useChartColors } from '../../../dashboard/trend/format';
import { useMediaQuery } from '../../../hooks/useMediaQuery';

const nf = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 });

export function PeriodsCard({ r }: { r: ReportSummary }) {
  const { t } = useTranslation('panel');
  const c = useChartColors();
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)');
  const periods = r.periods ?? [];
  const nps = periods.every((p) => p.average === null) && periods.some((p) => p.nps !== null);
  const deger = (p: (typeof periods)[number]) => (nps ? p.nps : p.average);
  const data = periods.map((p, i) => ({
    ...p,
    x: p.startAt ? formatDate(p.startAt, { day: 'numeric', month: 'short' }) : String(i + 1),
    v: deger(p),
  }));
  if (data.filter((d) => d.v !== null).length < 2) return null;
  const axis = { stroke: c.grid, tick: { fill: c.text, fontSize: 12 }, tickLine: false };

  const tip = ({ active, payload }: TooltipContentProps<ValueType, NameType>) => {
    const p = active ? (payload?.[0]?.payload as (typeof data)[number] | undefined) : undefined;
    if (!p) return null;
    return (
      <div className="ctip">
        <strong>{p.name}</strong>
        <span>{p.v === null ? t('reports.periods.hidden') : `${t(nps ? 'reports.periods.nps' : 'reports.periods.avg')}: ${nf.format(p.v)}`}</span>
        {p.n !== null && <span>{t('reports.periods.n', { count: p.n })}</span>}
      </div>
    );
  };

  return (
    <DashCard title={t('reports.periods.title')}>
      <div aria-hidden="true">
        <ResponsiveContainer width="100%" height={220}>
          <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
            <CartesianGrid stroke={c.grid} vertical={false} />
            <XAxis dataKey="x" {...axis} interval="preserveStartEnd" minTickGap={16} padding={{ left: 12, right: 12 }} />
            <YAxis {...axis} axisLine={false} width={40} domain={nps ? [-100, 100] : [1, 5]} />
            <Tooltip content={tip} cursor={{ stroke: c.text, strokeWidth: 1, strokeDasharray: '4 4' }} />
            <Line type="monotone" dataKey="v" stroke={c.line} strokeWidth={2.5} connectNulls={false}
              dot={{ r: 3.5, fill: c.line, stroke: c.surface, strokeWidth: 2 }} isAnimationActive={!reduced} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      {/* Ekran okuyucu için metin özeti */}
      <p className="sr-only">
        {data.map((p) => `${p.name}: ${p.v === null ? t('reports.periods.hidden') : nf.format(p.v)}`).join(', ')}
      </p>
      <p className="muted small">{t(nps ? 'reports.periods.noteNps' : 'reports.periods.note')}</p>
    </DashCard>
  );
}
