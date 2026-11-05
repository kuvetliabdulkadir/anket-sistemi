// KPI kartları (4'lü; telefonda 2×2): aktif anketlerim, gönderilen davet, ortalama katılım, eşik bekleyen.
// Önceki döneme göre değişim ok ikonu + metinle gösterilir (yalnız renkle değil). Kart tıklanınca ilgili listeye gider.
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Lock, Minus, TrendingDown, TrendingUp } from 'lucide-react';
import type { DashSummary, Kpi } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Skeleton } from '@anket/ui';

const nf = new Intl.NumberFormat('tr-TR');

function Delta({ kpi, unit }: { kpi: Kpi; unit?: string }) {
  const { t } = useTranslation('panel');
  if (kpi.previous === null) return <span className="kpi__delta">{t('dash.kpi.noPrev')}</span>;
  const diff = kpi.value - kpi.previous;
  const value = `${nf.format(Math.abs(diff))}${unit ? ` ${unit}` : ''}`;
  if (diff === 0) {
    return <span className="kpi__delta"><Minus size={14} aria-hidden="true" />{t('dash.kpi.same')}</span>;
  }
  const up = diff > 0;
  return (
    <span className={`kpi__delta ${up ? 'is-up' : 'is-down'}`}>
      {up ? <TrendingUp size={14} aria-hidden="true" /> : <TrendingDown size={14} aria-hidden="true" />}
      {t(up ? 'dash.kpi.up' : 'dash.kpi.down', { value })}
      <span className="kpi__vs">{t('dash.kpi.vsPrev')}</span>
    </span>
  );
}

function Tile({ to, label, value, foot }: { to: string; label: string; value: ReactNode; foot: ReactNode }) {
  return (
    <li>
      <Link to={to} className="kpi">
        <span className="kpi__label">{label}</span>
        <span className="kpi__value">{value}</span>
        {foot}
      </Link>
    </li>
  );
}

export function KpiCards({ data, loading }: { data?: DashSummary; loading: boolean }) {
  const { t } = useTranslation('panel');
  if (loading || !data) {
    return (
      <ul className="kpis" aria-busy="true">
        {[1, 2, 3, 4].map((i) => <li key={i}><Skeleton height={112} /></li>)}
      </ul>
    );
  }
  return (
    <ul className="kpis" aria-label={t('dash.kpi.label')}>
      <Tile to="/anketler?durum=aktif" label={t('dash.kpi.active')} value={nf.format(data.activeSurveys.value)} foot={<Delta kpi={data.activeSurveys} />} />
      <Tile to="/gonderimler" label={t('dash.kpi.sent')} value={nf.format(data.invitesSent.value)} foot={<Delta kpi={data.invitesSent} />} />
      <Tile
        to="/raporlar"
        label={t('dash.kpi.avg')}
        value={`%${data.avgParticipation.value}`}
        foot={<Delta kpi={data.avgParticipation} unit={t('dash.kpi.pointUnit')} />}
      />
      <Tile
        to="/anketler?durum=aktif"
        label={t('dash.kpi.locked')}
        value={<>{data.lockedSurveys > 0 && <Lock size={22} aria-hidden="true" />}{nf.format(data.lockedSurveys)}</>}
        foot={<span className="kpi__delta">{t('dash.kpi.lockedHint')}</span>}
      />
    </ul>
  );
}
