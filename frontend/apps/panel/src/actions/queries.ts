// Aksiyonlar (Faz 6) sorguları: anahtarlar tek yerde; yazma sonrası `aqk.all` ile hepsi yenilenir.
import { useQuery } from '@tanstack/react-query';
import { actionsApi, type ActionFilter } from '@anket/api';

export const aqk = {
  all: ['actions'] as const,
  list: (f: ActionFilter) => ['actions', 'list', f] as const,
  detail: (id: string) => ['actions', 'detail', id] as const,
  assignees: (unitId: string | null) => ['actions', 'assignees', unitId] as const,
  /** menüdeki "bana atanan gecikmiş" sayısı */
  badge: ['actions', 'badge'] as const,
};

export const useActionList = (f: ActionFilter) =>
  useQuery({ queryKey: aqk.list(f), queryFn: () => actionsApi.list(f), placeholderData: (prev) => prev });

export const useAction = (id: string | null) =>
  useQuery({ queryKey: aqk.detail(id ?? ''), queryFn: () => actionsApi.get(id!), enabled: !!id });

export const useAssignees = (unitId: string | null, enabled: boolean) =>
  useQuery({ queryKey: aqk.assignees(unitId), queryFn: () => actionsApi.assignees(unitId), enabled, staleTime: 60_000 });
