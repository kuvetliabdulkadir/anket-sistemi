// Gönderim (dispatch) uçlarının tipleri. Karşılığı frontend/packages/api/src/dispatchWizard.ts
// ve waves.ts — alan adları birebir aynı olmalı.

/** Kitle tanımı: seçimlerin birleşimi, eksi hariçler; rol süzgeci hepsine uygulanır. */
export interface AudienceSpec {
  people: string[];
  groups: string[];
  units: string[];
  withChildren: boolean;
  dealers: string[];
  dealerMode: 'customers' | 'employees';
  everyone: boolean;
  types: string[]; // rol kodları; boş = tüm roller
  excludePeople: string[];
  excludeGroups: string[];
}

export type SourceKey = 'people' | 'groups' | 'units' | 'dealers' | 'everyone';

export interface ScopeUnit {
  id: string;
  name: string;
  parentId: string | null;
  kind: 'org' | 'region' | 'dealer';
  people: number;
}

export interface AudienceScope {
  units: ScopeUnit[];
  groups: {
    id: string;
    name: string;
    kind: 'static' | 'dynamic';
    members: number;
  }[];
  total: number;
  byType: Record<string, number>;
}

export interface AudiencePerson {
  id: string;
  name: string;
  type: string;
  unit: string;
  hasPhone: boolean;
}

/** no_sms: yalnız SMS seçili · no_whatsapp: yalnız WhatsApp · no_consent: ikisi seçili, ikisine de izin yok */
export type UnreachableReason =
  | 'no_phone'
  | 'no_sms'
  | 'no_whatsapp'
  | 'no_consent'
  /** yalnız e-posta seçili, adres yok · e-posta + telefonlu kanal seçili, ikisi de yok */
  | 'no_email'
  | 'no_contact';

export interface AudiencePreview {
  total: number;
  sources: { key: SourceKey; label: string; count: number }[];
  duplicates: number;
  excluded: number;
  noPhone: number;
  noSms: number;
  unreachable: number;
  unreachableList: { id: string; name: string; reason: UnreachableReason }[];
}
