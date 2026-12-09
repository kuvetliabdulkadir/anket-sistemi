// Özet sekmesi: KPI kartları (katılım özeti burada) + boyut puanları (rapor etiketlerine, yoksa bölümlere göre ortalama)
// + küçük günlük katılım grafiği (K15). Ölçek sorusu yoksa boyut kartı yerine kısa açıklama (reports.dims.none).
import type { ReportSummary } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { DashCard } from '../../../dashboard/DashCard';
import { HBars } from '../charts/HBars';
import { DailyCard } from './DailyCard';
import { KpiTiles } from './KpiTiles';
import { PeriodsCard } from './PeriodsCard';

const nf1 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function SummaryTab({ r }: { r: ReportSummary }) {
  const { t } = useTranslation('panel');
  const dims = [...r.dimensions].sort((a, b) => b.avg - a.avg);
  return (
    <>
      <KpiTiles r={r} />
      {dims.length > 0 ? (
        <DashCard title={t(r.dimensionSource === 'tag' ? 'reports.dims.titleTag' : 'reports.dims.titleSection')}>
          <HBars max={5} label={t('reports.dims.titleTag')}
            rows={dims.map((d) => ({ id: d.label, label: d.label, value: d.avg, text: nf1.format(d.avg), sub: t('reports.dims.questions', { count: d.questions }) }))} />
          <p className="muted small">{t('reports.dims.scale')}</p>
        </DashCard>
      ) : (
        // Hiç cevap yokken "ölçek sorusu yok" demek yanlış: ölçek puanları cevap gelince görünür
        r.kpis && <p className="muted small">{t(r.participation?.completed === 0 ? 'reports.dims.noAnswer' : 'reports.dims.none')}</p>
      )}
      {/* Faz 6: dönem dönem puan (aynı anketin gönderimleri) */}
      {r.periods && r.periods.length > 1 && <PeriodsCard r={r} />}
      {r.daily.length > 0 && <DailyCard r={r} />}
    </>
  );
}
