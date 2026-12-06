// Genel Bakış sorguları ve dönem seçimi. Dönem adreste tutulur (?donem=ceyrek, ?donem=ozel&bas=…&bit=…).
// Her kart kendi sorgusunu kullanır: biri hata verirse diğerleri etkilenmez (tasarım 7.1 "Kısmi hata").
import { useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { dashboardApi, type DashPeriod, type TrendScope, type TrendUnit } from '@anket/api';
import { EN_UZUN_GUN } from './PeriodPicker';

const KIND: Record<string, DashPeriod['kind']> = { '30g': '30d', ceyrek: 'quarter', yil: 'year', ozel: 'custom' };
const SLUG: Record<DashPeriod['kind'], string> = { '30d': '30g', quarter: 'ceyrek', year: 'yil', custom: 'ozel' };
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function usePeriod(): [DashPeriod, (p: DashPeriod) => void] {
  const [sp, setSp] = useSearchParams();
  const kind = KIND[sp.get('donem') ?? ''] ?? '30d';
  const from = sp.get('bas') ?? '';
  const to = sp.get('bit') ?? '';
  // Özel aralık geçersizse (biçim, ters sıra, 3 yıldan uzun) varsayılan döneme düşer
  const gecerli =
    DATE.test(from) && DATE.test(to) && from <= to && (Date.parse(to) - Date.parse(from)) / 86400000 <= EN_UZUN_GUN;
  const period: DashPeriod = kind === 'custom' && gecerli ? { kind, from, to } : { kind: kind === 'custom' ? '30d' : kind };

  const set = (p: DashPeriod) => {
    const next = new URLSearchParams();
    if (p.kind !== '30d') next.set('donem', SLUG[p.kind]);
    if (p.kind === 'custom') {
      next.set('bas', p.from);
      next.set('bit', p.to);
    }
    setSp(next, { replace: true });
  };
  return [period, set];
}

export const dk = ['dashboard'] as const;
export const useDashSummary = (p: DashPeriod) => useQuery({ queryKey: [...dk, 'summary', p], queryFn: () => dashboardApi.summary(p) });
export const useTrend = (p: DashPeriod, scope: TrendScope, unit: TrendUnit) =>
  useQuery({ queryKey: [...dk, 'trend', p, scope, unit], queryFn: () => dashboardApi.trend(p, scope, unit), placeholderData: (prev) => prev });
export const useTrendOptions = () => useQuery({ queryKey: [...dk, 'trend-options'], queryFn: dashboardApi.trendOptions });
export const useUpcoming = () => useQuery({ queryKey: [...dk, 'upcoming'], queryFn: dashboardApi.upcoming });
export const useRecentWaves = (p: DashPeriod) => useQuery({ queryKey: [...dk, 'waves', p], queryFn: () => dashboardApi.recentWaves(p) });
export const useCompare = (p: DashPeriod, enabled: boolean) =>
  useQuery({ queryKey: [...dk, 'compare', p], queryFn: () => dashboardApi.compare(p), enabled });
export const useAutomations = () => useQuery({ queryKey: [...dk, 'automations'], queryFn: dashboardApi.automations });
export const useSystem = (enabled: boolean) => useQuery({ queryKey: [...dk, 'system'], queryFn: dashboardApi.system, enabled });
