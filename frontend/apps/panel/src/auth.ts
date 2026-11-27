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

/** Ayarlardan kapatılabilen özelliğin izni (aksiyonlar): kapalıyken sunucu listeden düşürür. */
const kapatilabilir = (p: Permission) => p.startsWith('action.');

/** Kişinin bu yetkisi var mı (admin her şeyi yapabilir; kapatılabilen özellikte sunucu listesine bakılır) */
export function can(me: Me | undefined, perm: Permission | Permission[]): boolean {
  if (!me) return false;
  const list = Array.isArray(perm) ? perm : [perm];
  return list.some((p) => (me.isAdmin && !kapatilabilir(p)) || me.permissions.includes(p));
}

/** Herhangi bir yönetim yetkisi var mı (yoksa menü ve yönetim sayfaları görünmez) */
export function hasManagement(me: Me | undefined): boolean {
  return !!me && (me.isAdmin || me.permissions.length > 0);
}
