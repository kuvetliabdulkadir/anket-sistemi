// Özet: küçük günlük katılım grafiği (K15). Son 14 dilim gösterilir; tamamı Excel'de.
// Anonimde eşiğe ulaşmayan günler sunucuda birleştirilmiş gelir ("13–15 Eki"); bu durumda not düşülür.
import type { ReportSummary } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { DashCard } from '../../../dashboard/DashCard';
import { Columns } from '../charts/Columns';
import { rangeLabel } from './dayRange';

const EN_FAZLA = 14;

export function DailyCard({ r }: { r: ReportSummary }) {
  const { t } = useTranslation('panel');
  const dilimler = r.daily.slice(-EN_FAZLA);
  const birlesik = r.daily.some((d) => d.from.slice(0, 10) !== d.to.slice(0, 10));
  return (
    <DashCard title={t('reports.daily.title')}>
      {dilimler.length < 2 ? (
        <p className="muted small">{t('reports.daily.few')}</p>
      ) : (
        <Columns
          label={t('reports.daily.title')}
          items={dilimler.map((d) => ({ id: d.from, label: rangeLabel(d.from, d.to), value: d.count }))}
        />
      )}
      {birlesik && <p className="muted small">{t('reports.daily.merged', { count: r.threshold })}</p>}
    </DashCard>
  );
}
