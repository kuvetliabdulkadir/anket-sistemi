// Aksiyon yetki kararları (plan K1–K3). Sunucu denetimleri ve ekrana dönen can.* bayrakları
// aynı fonksiyonlardan beslenir; kural değişince tek yer değişir.
//   - Düzenleme / takipçi / iptal: yönetici (action.manage + birim kapsamda).
//   - Durum değiştirme: yönetici ya da sorumlu (iptal geçişini gecisHatasi ayrıca yalnız yöneticiye bırakır).
//   - Not ekleme: yönetici, sorumlu ya da takipçi.
// İptal edilmiş aksiyon: sunucu denetimi rolü sorar, "son durum" hatası ayrı verilir;
// ekran bayrakları (edit, changeState, cancel) ise iptalde kapalıdır. Not yazma iptalde de açıktır.
import { scopeCovers, type Scope } from '../../auth/lib/scope.js';
import type { AksiyonDurumu } from './action-rules.js';

/** Birim kapsamda mı (birimsiz = yalnız sınırsız kapsam). */
export function birimKapsamda(scope: Scope, unitPath: string | null): boolean {
  return unitPath ? scopeCovers(scope, unitPath) : scope.allUnits;
}

/** Bakan kullanıcının aksiyondaki rolü. */
export interface AksiyonRolu {
  yonetici: boolean;
  sorumlu: boolean;
  takipci: boolean;
}

export function aksiyonRolu(
  k: { user: { userId: string }; manage: boolean; scope: Scope },
  d: { owner_id: string; unit_path: string | null },
  takipci = false,
): AksiyonRolu {
  return {
    yonetici: k.manage && birimKapsamda(k.scope, d.unit_path),
    sorumlu: d.owner_id === k.user.userId,
    takipci,
  };
}

export const duzenleyebilir = (r: AksiyonRolu) => r.yonetici;
export const durumDegistirebilir = (r: AksiyonRolu) => r.yonetici || r.sorumlu;
export const notYazabilir = (r: AksiyonRolu) =>
  r.yonetici || r.sorumlu || r.takipci;

/** Ekrana dönen can.* bayrakları. */
export function ekranYetkileri(r: AksiyonRolu, durum: AksiyonDurumu) {
  const acik = durum !== 'cancelled';
  return {
    edit: duzenleyebilir(r) && acik,
    changeState: durumDegistirebilir(r) && acik,
    cancel: duzenleyebilir(r) && acik,
    comment: notYazabilir(r),
  };
}
