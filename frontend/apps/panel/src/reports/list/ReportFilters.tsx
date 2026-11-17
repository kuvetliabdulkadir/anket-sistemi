// Raporlar süzgeçleri adres çubuğunda (?durum=bitti&donem=90d&kategori=cat-1) + süzgeç çubuğu.
import { Select } from '../../components/Select';
import { useSearchParams } from 'react-router';
import type { Category, ReportListQuery, ReportPeriod, ReportStatus } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button } from '@anket/ui';

const STATUS: Record<string, ReportStatus> = { aktif: 'active', bitti: 'finished', arsiv: 'archived' };
const SLUG = Object.fromEntries(Object.entries(STATUS).map(([k, v]) => [v, k])) as Record<ReportStatus, string>;
const PERIODS: ReportPeriod[] = ['30d', '90d', 'year'];

export function useReportParams() {
  const [sp, setSp] = useSearchParams();
  const period = sp.get('donem') as ReportPeriod | null;
  const query: ReportListQuery = {
    status: STATUS[sp.get('durum') ?? ''] ?? 'all',
    period: period && PERIODS.includes(period) ? period : 'all',
    categoryId: sp.get('kategori') ?? undefined,
  };
  const set = (key: string, value: string | undefined) =>
    setSp((prev) => {
      const next = new URLSearchParams(prev);
      if (value) next.set(key, value);
      else next.delete(key);
      return next;
    }, { replace: true });
  return {
    query,
    filtered: query.status !== 'all' || query.period !== 'all' || !!query.categoryId,
    setStatus: (s: ReportStatus | 'all') => set('durum', s === 'all' ? undefined : SLUG[s]),
    setPeriod: (p: ReportPeriod) => set('donem', p === 'all' ? undefined : p),
    setCategory: (id: string | undefined) => set('kategori', id),
    clear: () => setSp(new URLSearchParams(), { replace: true }),
  };
}

export type ReportParams = ReturnType<typeof useReportParams>;

export function ReportFilters({ p, categories }: { p: ReportParams; categories: Category[] }) {
  const { t } = useTranslation('panel');
  const f = (k: string) => t(`reports.filter.${k}`);
  return (
    <div className="fbar" role="search" aria-label={f('label')}>
      <Select className="ui-input fbar__select" aria-label={f('status')} value={p.query.status} onChange={(e) => p.setStatus(e.target.value as ReportStatus | 'all')}>
        <option value="all">{f('statusAll')}</option>
        {(['active', 'finished', 'archived'] as const).map((s) => <option key={s} value={s}>{t(`surveys.tabs.${s}`)}</option>)}
      </Select>
      <Select className="ui-input fbar__select" aria-label={f('period')} value={p.query.period} onChange={(e) => p.setPeriod(e.target.value as ReportPeriod)}>
        <option value="all">{t('surveys.filter.periodAll')}</option>
        <option value="30d">{t('surveys.filter.period30d')}</option>
        <option value="90d">{t('surveys.filter.period90d')}</option>
        <option value="year">{t('surveys.filter.periodYear')}</option>
      </Select>
      <Select className="ui-input fbar__select" aria-label={t('surveys.filter.category')} value={p.query.categoryId ?? ''} onChange={(e) => p.setCategory(e.target.value || undefined)}>
        <option value="">{t('surveys.filter.categoryAll')}</option>
        {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </Select>
      {p.filtered && <Button variant="ghost" size="sm" onClick={p.clear}>{t('surveys.clearFilters')}</Button>}
    </div>
  );
}
