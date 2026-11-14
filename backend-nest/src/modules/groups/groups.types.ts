// Grup uçlarının yanıt tipleri. Karşılığı frontend/packages/api/src/groups.ts —
// alan adları ve biçimleri birebir aynı olmalı, ekran bu tipleri doğrudan kullanıyor.
//
// İki grup türü var:
//   static  → üyeler elle seçilir, people.group_members tablosunda durur
//   dynamic → üye listesi tutulmaz, kural (rule) her okumada yeniden çalıştırılır
//
// Kapsam kuralı (Kişiler modülündekiyle aynı): yöneticinin kapsamı dışındaki üye
// görünmez, yalnız SAYISI verilir ("+12 kapsam dışı"). Böylece grubun büyüklüğü
// doğru anlaşılır ama görmeye yetkisi olmayan kişi ifşa edilmez.

import type { PersonType } from '../people/people.types.js';

/** Grup türü; kayıt açıldıktan sonra değişmez. */
export type GroupKind = 'static' | 'dynamic';

/** Dinamik grup koşulu. Koşullar VE ile bağlanır. */
export interface GroupRule {
  /** unit = kişinin birimi, type = kişi türü, source = kaydın kaynağı. */
  field: 'unit' | 'type' | 'source';
  /** under = o birim ve ALTINDAKİLER (yalnız unit alanında). */
  op: 'under' | 'eq' | 'neq';
  /** unit alanında birim KİMLİĞİ, diğerlerinde enum değeri. */
  value: string;
}

/** Listedeki bir satır. */
export interface GroupSummary {
  id: string;
  name: string;
  description: string;
  kind: GroupKind;
  /** Kapsamdaki aktif üye sayısı. */
  members: number;
  /** Kapsam dışındaki aktif üye sayısı (yalnız sayı, kimlik yok). */
  outOfScope: number;
  /** Grubu açan kullanıcının adı; kullanıcı silinmişse boş metin. */
  createdBy: string;
  lastUsedAt: string | null;
  active: boolean;
}

/** Üye satırı (yalnız kapsam içindekiler listelenir). */
export interface GroupMember {
  id: string;
  name: string;
  type: PersonType;
  unit: string;
}

/** Grup çekmecesi. */
export interface GroupDetail extends GroupSummary {
  rules: GroupRule[];
  memberRows: GroupMember[];
  /**
   * Grubun kullanıldığı gönderimler. Gönderim modülü henüz yazılmadığı ve gönderim
   * kitlesinde hangi grubun seçildiği hiçbir yerde tutulmadığı için Faz 1'de BOŞ döner;
   * Gönderimler adımında gerçek veriyle dolacak (onaylandı).
   */
  usedIn: { id: string; name: string; startAt: string | null }[];
  /** Ekran düzenleme düğmelerini buna göre çizer ("Grupları yönet" izni). */
  canEdit: boolean;
  /** Satır sürümü (xmin). Düzenleme gövdesinde geri gönderilir; eskiyse 409. */
  version: number;
}

/** Kural önizlemesi: "Şu an 214 kişi" + ilk 20 kişi. */
export interface GroupPreview {
  count: number;
  sample: GroupMember[];
}
