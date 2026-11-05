// Yöneticiler ekranlarının sunucu sorguları (önbellek anahtarları tek yerde).
// Yetki değişince "me" de yenilenir: tanıtımda kendi rolünün yetkisi değiştiyse menü hemen güncellenir.
import { useQuery, type QueryClient } from '@tanstack/react-query';
import { managersApi, packagesApi, type ManagerQuery } from '@anket/api';

export const mqk = {
  all: ['managers'] as const,
  list: (q: ManagerQuery) => ['managers', 'list', q] as const,
  pending: ['managers', 'pending'] as const,
  one: (id: string) => ['managers', 'one', id] as const,
  activity: (id: string) => ['managers', 'activity', id] as const,
  targets: (id: string) => ['managers', 'targets', id] as const,
  catalog: ['permissions', 'catalog'] as const,
  packages: ['managers', 'packages'] as const,
};

/** Yetki, kapsam ve anket devri birçok ekranı etkiler (menü, anketler, gönderimler, raporlar): hepsi yenilenir */
export function refreshManagers(qc: QueryClient) {
  qc.invalidateQueries();
}

export const useCatalog = () => useQuery({ queryKey: mqk.catalog, queryFn: managersApi.catalog, staleTime: Infinity });
export const useManagers = (q: ManagerQuery) => useQuery({ queryKey: mqk.list(q), queryFn: () => managersApi.list(q), placeholderData: (prev) => prev });
export const usePendingUsers = () => useQuery({ queryKey: mqk.pending, queryFn: managersApi.pending });
export const useManager = (id: string) => useQuery({ queryKey: mqk.one(id), queryFn: () => managersApi.get(id) });
export const usePackages = () => useQuery({ queryKey: mqk.packages, queryFn: packagesApi.list });
