// Özet KPI kartları: katılım (halka), genel ortalama, eNPS/NPS, olumlu yüzdesi.
// Önceki gönderime göre değişim ok ikonu + metinle (yalnız renkle değil). Değer yoksa kart çıkmaz.
import type { ReactNode } from 'react';
import { Minus, TrendingDown, TrendingUp } from 'lucide-react';
import type { KpiValue, ReportSummary } from '@anket/api';
import { useTranslation } from '@anket/i18n';

const nf1 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nf = new Intl.NumberFormat('tr-TR');
const signed = (v: number) => (v > 0 ? `+${nf.format(v)}` : nf.format(v));

function Ring({ pct }: { pct: number }) {
  const r = 22;
  const c = 2 * Math.PI * r;
  return (
    <svg width="56" height="56" viewBox="0 0 56 56" aria-hidden="true" className="ring">
      <circle cx="28" cy="28" r={r} className="ring__track" />
      <circle cx="28" cy="28" r={r} className="ring__value" strokeDasharray={`${(c * Math.min(pct, 100)) / 100} ${c}`} transform="rotate(-90 28 28)" />
    </svg>
  );
}

function Delta({ k, fmt, unit }: { k: KpiValue; fmt: (n: number) => string; unit?: string }) {
  const { t } = useTranslation('panel');
  if (k.previous === null) return null;
  const diff = Math.round((k.value - k.previous) * 10) / 10;
  if (diff === 0) return <span className="kpi__delta"><Minus size={14} aria-hidden="true" />{t('dash.kpi.same')}</span>;
  const up = diff > 0;
  return (
    <span className={`kpi__delta ${up ? 'is-up' : 'is-down'}`}>
      {up ? <TrendingUp size={14} aria-hidden="true" /> : <TrendingDown size={14} aria-hidden="true" />}
      {t(up ? 'dash.kpi.up' : 'dash.kpi.down', { value: `${fmt(Math.abs(diff))}${unit ?? ''}` })}
      <span className="kpi__vs">{t('reports.kpi.vsPrev')}</span>
    </span>
  );
}

/** Önceki gönderim varsa değişim, yoksa kısa açıklama */
function Foot({ k, hint, fmt, unit }: { k: KpiValue; hint: string; fmt: (n: number) => string; unit?: string }) {
  return k.previous === null ? <span className="kpi__delta">{hint}</span> : <Delta k={k} fmt={fmt} unit={unit} />;
}

function Tile({ label, value, foot, aside }: { label: string; value: ReactNode; foot?: ReactNode; aside?: ReactNode }) {
  return (
    <li className="kpi rkpi">
      <div className="rkpi__text">
        <span className="kpi__label">{label}</span>
        <span className="kpi__value">{value}</span>
        {foot}
      </div>
      {aside}
    </li>
  );
}

export function KpiTiles({ r }: { r: ReportSummary }) {
  const { t } = useTranslation('panel');
  const k = r.kpis;
  if (!k || !r.participation) return null;
  const p = r.participation;
  return (
    <ul className="kpis" aria-label={t('reports.kpi.label')}>
      <Tile label={t('reports.kpi.participation')} value={`%${k.participationRate}`} aside={<Ring pct={k.participationRate} />}
        foot={<span className="kpi__delta">{t('reports.meta.participation', { completed: nf.format(p.completed), invited: nf.format(p.invited) })}</span>} />
      {k.average && (
        <Tile label={t('reports.kpi.average')} value={<>{nf1.format(k.average.value)}<small className="rkpi__of">/ 5</small></>}
          foot={<Foot k={k.average} hint={t('reports.kpi.averageHint')} fmt={nf1.format} />} />
      )}
      {k.nps && <Tile label={t('reports.kpi.nps')} value={signed(k.nps.value)} foot={<Foot k={k.nps} hint={t('reports.kpi.npsHint')} fmt={nf.format} />} />}
      {k.positive && (
        <Tile label={t('reports.kpi.positive')} value={`%${k.positive.value}`}
          foot={<Foot k={k.positive} hint={t('reports.kpi.positiveHint')} fmt={nf.format} unit={` ${t('dash.kpi.pointUnit')}`} />} />
      )}
    </ul>
  );
}
