// Otomatik gönderim sorguları. Önek ['automations'] yenilenince liste ve detay birlikte yenilenir.
import { useQuery } from '@tanstack/react-query';
import { automationsApi, type StatsPeriod } from '@anket/api';

export const aqk = {
  all: ['automations'] as const,
  meta: ['automations', 'meta'] as const,
  list: ['automations', 'list'] as const,
  detail: (id: string) => ['automations', 'detail', id] as const,
  events: (id: string) => ['automations', 'events', id] as const,
  stats: (id: string, p: StatsPeriod) => ['automations', 'stats', id, p] as const,
  follow: (id: string) => ['automations', 'follow', id] as const,
};

export const useAutoMeta = () => useQuery({ queryKey: aqk.meta, queryFn: automationsApi.meta, staleTime: 60_000 });
export const useRules = () => useQuery({ queryKey: aqk.list, queryFn: automationsApi.list });
export const useRule = (id: string | undefined) =>
  useQuery({ queryKey: aqk.detail(id ?? ''), queryFn: () => automationsApi.get(id!), enabled: !!id, retry: false });
