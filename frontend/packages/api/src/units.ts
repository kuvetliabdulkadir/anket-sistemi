// Birimler ve Bayiler API'si — tasarım 7.7. Hiçbir birim koda gömülü değil; ağaç tamamen veriden gelir.
// "Birimleri yönet" yetkisi olmayan yönetici yalnız kapsamındaki ağacı salt okunur görür.
import { apiFetch } from './client';

export type UnitIcon = 'building' | 'factory' | 'store' | 'map' | 'folder' | 'briefcase';

export interface UnitType {
  id: string;
  name: string; // Şirket, Bina, Tesis, Departman, Bölge, Bayi…
  icon: UnitIcon;
  dealerLike: boolean; // "bayi gibi davranır": müşteri bağlanabilir
}

export interface UnitNode {
  id: string;
  name: string;
  typeId: string;
  parentId: string | null;
  code: string;
  active: boolean;
  people: number; // doğrudan bağlı aktif kişi
  total: number; // alt birimlerle birlikte aktif kişi
}

export interface UnitTree {
  units: UnitNode[]; // kapsamdaki birimler (kökler kapsamın tepesi)
  types: UnitType[];
  canManage: boolean;
  canManageTypes: boolean; // türler kurum geneli: yalnız kapsamı tüm kurum olan yönetici düzenler
}

export interface UnitDetail extends UnitNode {
  address: string;
  city: string;
  contact: string;
  history: { at: string; by: string; text: string }[];
}

export interface UnitBody {
  name: string;
  typeId: string;
  parentId: string;
  code: string;
  address: string;
  city: string;
  contact: string;
}

export const unitsApi = {
  tree: (inactive = false) => apiFetch<UnitTree>(`/units${inactive ? '?inactive=1' : ''}`),
  get: (id: string) => apiFetch<UnitDetail>(`/units/${id}`),
  create: (body: UnitBody) => apiFetch<UnitDetail>('/units', { method: 'POST', body }),
  update: (id: string, body: UnitBody) => apiFetch<UnitDetail>(`/units/${id}`, { method: 'PUT', body }),
  /** Taşıma: kendisinin altına taşınamaz (döngü). Kişiler birimle birlikte gider; eski raporlar etkilenmez. */
  move: (id: string, parentId: string) => apiFetch<void>(`/units/${id}/move`, { method: 'POST', body: { parentId } }),
  /** Aktif kişisi veya alt birimi olan birim pasife alınamaz (409) */
  deactivate: (id: string) => apiFetch<void>(`/units/${id}/deactivate`, { method: 'POST' }),
  reactivate: (id: string) => apiFetch<void>(`/units/${id}/reactivate`, { method: 'POST' }),
  deleteType: (id: string) => apiFetch<void>(`/unit-types/${id}`, { method: 'DELETE' }),
  saveType: (t: Omit<UnitType, 'id'> & { id?: string }) => apiFetch<UnitType>('/unit-types', { method: 'POST', body: t }),
};
