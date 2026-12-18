// Kişiler API'si — tasarım 7.6.1 ve 7.6.4. Yönetici yalnız KENDİ kapsamındaki birimlerin kişilerini görür.
// Telefon varsayılan maskeli gelir ("•••• 1234"); açık hali özel izinle istenir ve her açılış loglanır.
// Kayıt bütünlüğü sunucuda uygulanır; arayüz "checkDuplicates" ile sonucu kaydetmeden önce gösterir.
import { apiFetch } from './client';
import type { PersonType } from './dispatchWizard';

export type PersonSource = 'manual' | 'excel' | 'integration';

export interface PersonListItem {
  id: string;
  firstName: string;
  lastName: string;
  /** GEÇİŞ: rollerin ilki. Yeni ekranlar `roles` okumalı — bkz. personRoles.ts. */
  type: PersonType;
  /** Kişinin taşıdığı rol kodları (PersonRole.code), sıralı. */
  roles: string[];
  unitId: string;
  unitName: string;
  phoneMasked: string | null; // "•••• 1234"; telefonu yoksa null
  externalRef: string | null; // sicil no / cari kod
  smsOk: boolean;
  whatsappOk: boolean;
  /** E-postayla anket daveti (çok kanallı); "abonelikten çık" kapatır */
  emailOk: boolean;
  source: PersonSource;
  active: boolean;
  updatedAt: string;
}

export interface PeopleQuery {
  q?: string; // ad, sicil/cari kod, telefonun son 4 hanesi
  type?: PersonType;
  roles?: string; // rol kodları virgülle; kişi BİRİNİ taşıyorsa listeye girer
  unitId?: string; // alt birimler dahil
  source?: PersonSource;
  status?: 'active' | 'inactive' | 'all'; // varsayılan aktif
  phone?: 'yes' | 'no';
  page?: number;
}

export interface PeopleListResult {
  items: PersonListItem[];
  total: number;
  pageSize: number;
  canRevealPhone: boolean;
  /**
   * `units.manage` izni. DİKKAT: toplu "Birim değiştir" eylemi buna bağlı DEĞİL —
   * POST /people/bulk yalnız people.manage ister (tekil kişi düzenlemede birim seçmek
   * de öyle), kapsam denetimi ayrıca yapılıyor. Bu bayrağı birim YÖNETİMİNE giden bir
   * kısayolu göstermek için kullanın; toplu eylemi gizlemek için kullanmayın, yoksa
   * arayüz sunucudan katı olur ve çalışan bir yetki gizlenir.
   */
  canManageUnits: boolean;
}

export interface PersonDetail extends PersonListItem {
  email: string | null;
  groupIds: string[];
  version: string; // aynı anda düzenleme kontrolü
  /** Entegrasyon kaydında kimlik alanları kilitli; yalnız gruplar ve izinler düzenlenir */
  locked: boolean;
  /** Numaraya / adrese konmuş gönderim engelleri; izin anahtarlarından ayrıdır */
  blocks: ChannelBlock[];
}

export type BlockChannel = 'sms' | 'whatsapp' | 'email';

/**
 * Gönderim engeli: invalid_number (SMS ve WhatsApp), not_on_whatsapp (14 gün), invalid_email.
 * Numara / adres değişince kendiliğinden kalkar; kartta "Engeli kaldır" ile de kaldırılır.
 */
export interface ChannelBlock {
  channel: BlockChannel;
  reason: string;
  since: string;
  /** Süreli engelde bitiş; kalıcıysa null */
  until: string | null;
}

/** Kaydetme gövdesi. Telefon serbest biçimde gelebilir; sunucu +905xxxxxxxxx biçimine çevirir. */
export interface PersonBody {
  type: PersonType;
  /**
   * Rol kodları. Gönderilmezse eklemede kişi `type` rolünü alır, düzenlemede mevcut
   * roller KORUNUR. Gönderilirse `type` de içinde olmalıdır.
   */
  roles?: string[];
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  externalRef: string;
  unitId: string;
  smsOk: boolean;
  whatsappOk: boolean;
  /** Gönderilmezse eklemede açık, düzenlemede korunur */
  emailOk?: boolean;
  groupIds: string[];
  version?: string;
  reason?: string; // ad/soyad değişikliği veya "farklı kişi, yeni ekle" gerekçesi
  mergeInto?: string; // "Mevcut kaydı güncelle" seçildiyse o kaydın kimliği
}

export interface PersonRef {
  id: string;
  name: string;
  unit: string;
  phoneLast4: string | null;
  source: PersonSource;
  active: boolean;
}

/** Kaydetmeden önceki kontrol (7.6.4) */
export interface DuplicateCheck {
  /** Kesin çakışma: kayıt engellenir */
  conflicts: { field: 'phone' | 'externalRef'; person: PersonRef }[];
  /** Olası tekrar: kullanıcı karar verir */
  similar: PersonRef[];
  /** Aynı kişi pasif olarak var: "aktifleştirilsin mi?" */
  inactive: PersonRef | null;
  /** Düzenlemede kimlik değişikliği: ad+telefon birlikte (engel), yalnız ad (gerekçe), tür değişimi (engel) */
  identity: 'blocked' | 'typeChange' | 'reasonRequired' | null;
  /** Ad Türkçe kurala göre düzeltildiyse yeni hali ("aHMET" → "Ahmet") */
  normalized: { firstName: string; lastName: string; phone: string | null };
  /** Telefon biçimi geçersiz */
  phoneInvalid: boolean;
}

export interface HistoryRow {
  at: string;
  by: string;
  field: string; // "Soyad", "Telefon", "Birim", "Durum"…
  from: string;
  to: string;
  reason: string | null;
}

/** Toplu işlem. 'reactivate' yalnız pasif kayıtlarda anlamlıdır. */
export type BulkAction = 'addToGroup' | 'changeUnit' | 'deactivate' | 'reactivate';

const qs = (o: object) => {
  const p = new URLSearchParams();
  Object.entries(o).forEach(([k, v]) => { if (v !== undefined && v !== '' && v !== null) p.set(k, String(v)); });
  const s = p.toString();
  return s ? `?${s}` : '';
};

export const peopleApi = {
  list: (q: PeopleQuery) => apiFetch<PeopleListResult>(`/people${qs(q)}`),
  /** Dışa aktarma: süzgece uyan tüm satırlar (telefon maskeli) */
  exportRows: (q: PeopleQuery) => apiFetch<{ items: PersonListItem[] }>(`/people/export${qs(q)}`),
  get: (id: string) => apiFetch<PersonDetail>(`/people/${id}`),
  checkDuplicates: (body: PersonBody, id?: string) => apiFetch<DuplicateCheck>(`/people/check${qs({ id })}`, { method: 'POST', body }),
  create: (body: PersonBody) => apiFetch<PersonDetail>('/people', { method: 'POST', body }),
  update: (id: string, body: PersonBody) => apiFetch<PersonDetail>(`/people/${id}`, { method: 'PUT', body }),
  deactivate: (id: string) => apiFetch<void>(`/people/${id}/deactivate`, { method: 'POST' }),
  reactivate: (id: string) => apiFetch<void>(`/people/${id}/reactivate`, { method: 'POST' }),
  unblock: (id: string, channel: BlockChannel) => apiFetch<void>(`/people/${id}/unblock`, { method: 'POST', body: { channel } }),
  /**
   * Telefonun açık hali: "Telefonu açık görme" izni; her açılış loglanır.
   * Gerekçe ZORUNLU ve her açmaya ayrı yazılır (5 dakikalık kod penceresi boyunca
   * tekrar kod sorulmasa da gerekçe tekrar sorulur); denetim kaydına geçer.
   */
  revealPhone: (id: string, justification: string) =>
    apiFetch<{ phone: string }>(`/people/${id}/reveal-phone`, { method: 'POST', body: { justification } }),
  history: (id: string) => apiFetch<HistoryRow[]>(`/people/${id}/history`),
  bulk: (action: BulkAction, ids: string[], value?: string) =>
    apiFetch<{ done: number; skipped: number }>('/people/bulk', { method: 'POST', body: { action, ids, value } }),
};
