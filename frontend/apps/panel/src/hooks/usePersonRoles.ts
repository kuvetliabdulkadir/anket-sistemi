// Kurumun kişi rolleri. Kişi kartı, süzgeç, grup kuralı ve yönetici kapsamı aynı listeden
// beslensin diye tek yerde: rol adları artık koda gömülü değil, Ayarlar'dan yönetiliyor.
import { useQuery } from '@tanstack/react-query';
import { personRolesApi, type PersonRole } from '@anket/api';

export const PERSON_ROLES_KEY = ['personRoles'] as const;

export function usePersonRoles(): { roles: PersonRole[]; isLoading: boolean } {
  const q = useQuery({
    queryKey: PERSON_ROLES_KEY,
    queryFn: personRolesApi.list,
    // Katalog nadiren değişir; ekranlar arası gezinirken tekrar tekrar çekilmesin.
    staleTime: 5 * 60_000,
  });

  return { roles: q.data ?? [], isLoading: q.isLoading };
}

/** Yalnız yeni atama yapılabilen roller; pasif rol listede ama seçilemez. */
export function activeRoles(roles: PersonRole[]): PersonRole[] {
  return roles.filter((r) => r.status === 'active');
}

/** Rol kodu → ekranda görünen ad. Katalogda yoksa kodun kendisi yazılır. */
export function roleName(roles: PersonRole[], code: string): string {
  return roles.find((r) => r.code === code)?.name ?? code;
}
