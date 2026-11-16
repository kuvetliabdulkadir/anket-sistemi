// Kişi rolleri API'si — çoklu rol planı. Bir kişi birden çok rol taşıyabilir
// (mağazadan alışveriş yapan çalışan hem çalışan hem müşteridir).
//
// Roller kuruma ait: Çalışan / Müşteri / Paydaş sistem rolü olarak gelir, kurum yenisini
// ekler. Rolün KODU kalıcıdır — davet ve cevap anlık görüntülerinde o saklanır, bu yüzden
// oluşturduktan sonra değişmez; ekranda görünen ad (name) serbesttir.
//
// Okuma her oturuma açık (rol adı kişi kartından gönderim hedefine kadar her ekranda
// lazım), yazma yalnız Admin'de.
import { apiFetch } from './client';

export interface PersonRole {
  id: string;
  /** Kalıcı kod, değişmez: 'employee' | 'customer' | 'stakeholder' | kurumun eklediği. */
  code: string;
  name: string;
  /** Sistem rolü: pasife alınamaz, adı değişebilir. */
  isSystem: boolean;
  sort: number;
  status: 'active' | 'passive';
  /** Bu rolü taşıyan aktif kişi sayısı. */
  personCount: number;
}

export interface PersonRoleBody {
  /** Yalnız oluştururken: küçük harf, rakam ve alt çizgi. */
  code: string;
  name: string;
  sort: number;
}

/** Düzenlemede kod gönderilmez. */
export type PersonRoleEditBody = Omit<PersonRoleBody, 'code'>;

export const personRolesApi = {
  list: () => apiFetch<PersonRole[]>('/person-roles'),
  create: (body: PersonRoleBody) =>
    apiFetch<PersonRole>('/person-roles', { method: 'POST', body }),
  update: (id: string, body: PersonRoleEditBody) =>
    apiFetch<PersonRole>(`/person-roles/${id}`, { method: 'PUT', body }),
  /** Pasife alır; rolü taşıyan kişiler rolü korur, yalnız yeni atama yapılamaz. */
  deactivate: (id: string) => apiFetch<void>(`/person-roles/${id}`, { method: 'DELETE' }),
  reactivate: (id: string) =>
    apiFetch<void>(`/person-roles/${id}/reactivate`, { method: 'POST' }),
};
