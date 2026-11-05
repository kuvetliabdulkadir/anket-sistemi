// Kişiler, gruplar ve birimler ekranlarının sunucu sorguları (önbellek anahtarları tek yerde).
// Kişi kaydı değişince kişiler + gruplar + birim sayıları + gönderim kitlesi birlikte yenilenir.
import { useQuery, type QueryClient } from '@tanstack/react-query';
import { groupsApi, peopleApi, unitsApi, type PeopleQuery } from '@anket/api';

export const pqk = {
  people: ['people'] as const,
  list: (q: PeopleQuery) => ['people', 'list', q] as const,
  person: (id: string) => ['people', 'one', id] as const,
  history: (id: string) => ['people', 'history', id] as const,
  groups: ['groups'] as const,
  group: (id: string) => ['groups', id] as const,
  units: ['units'] as const,
  tree: (inactive: boolean) => ['units', 'tree', inactive] as const,
  unit: (id: string) => ['units', 'one', id] as const,
  imports: ['imports'] as const,
};

/** Rehber değişikliğinden sonra ilgili her şeyi yeniler (sihirbazın kitle sayıları dahil) */
export function refreshDirectory(qc: QueryClient) {
  [pqk.people, pqk.groups, pqk.units, pqk.imports, ['wizard']].forEach((queryKey) => qc.invalidateQueries({ queryKey }));
}

export const usePeople = (q: PeopleQuery) => useQuery({ queryKey: pqk.list(q), queryFn: () => peopleApi.list(q), placeholderData: (prev) => prev });
export const usePerson = (id: string | null) => useQuery({ queryKey: pqk.person(id ?? ''), queryFn: () => peopleApi.get(id!), enabled: !!id });
export const usePersonHistory = (id: string, enabled: boolean) => useQuery({ queryKey: pqk.history(id), queryFn: () => peopleApi.history(id), enabled });
export const useGroups = () => useQuery({ queryKey: pqk.groups, queryFn: groupsApi.list });
export const useGroup = (id: string | null) => useQuery({ queryKey: pqk.group(id ?? ''), queryFn: () => groupsApi.get(id!), enabled: !!id });
export const useUnitTree = (inactive = false) => useQuery({ queryKey: pqk.tree(inactive), queryFn: () => unitsApi.tree(inactive), staleTime: 30_000 });
export const useUnit = (id: string | null) => useQuery({ queryKey: pqk.unit(id ?? ''), queryFn: () => unitsApi.get(id!), enabled: !!id });
