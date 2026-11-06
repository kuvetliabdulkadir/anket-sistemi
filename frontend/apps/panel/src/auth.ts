// Oturumdaki kişi ve yetki kontrolü.
// Arayüzdeki gizleme yalnız kolaylıktır; asıl kontrol sunucuda yapılır.
import { useQuery } from '@tanstack/react-query';
import { ApiError, authApi, type Me, type Permission } from '@anket/api';

/** Oturumdaki kişiyi getirir (tüm sayfalar paylaşır) */
export function useMe() {
  return useQuery({
    queryKey: ['me'],
    queryFn: authApi.me,
    // 401 "oturum yok" demektir, geçici bir arıza değil: tekrar denemek giriş ekranını geciktirir.
    retry: (deneme, hata) => !(hata instanceof ApiError && hata.status === 401) && deneme < 1,
  });
}

/** Kişinin bu yetkisi var mı (admin her şeyi yapabilir) */
export function can(me: Me | undefined, perm: Permission | Permission[]): boolean {
  if (!me) return false;
  if (me.isAdmin) return true;
  const list = Array.isArray(perm) ? perm : [perm];
  return list.some((p) => me.permissions.includes(p));
}

/** Herhangi bir yönetim yetkisi var mı (yoksa yalnız Bekleyen Anketlerim görünür) */
export function hasManagement(me: Me | undefined): boolean {
  return !!me && (me.isAdmin || me.permissions.length > 0);
}
