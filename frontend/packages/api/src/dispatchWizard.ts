// Gönderim sihirbazı API'si — tasarım 7.4.2. Kitle, kanal, zamanlama ve başlatma.
// Kapsam (K2): yönetici yalnız gönderim kapsamındaki birim ve kişileri görür; kapsam dışı hiçbir şey listelenmez.
import type { RecurrenceBody } from './recurrences';
import { apiFetch } from './client';
import type { PrivacyMode } from './types';
import type { Channel } from './waves';

/** Rol kodu (people.roles.code). Sabit üçlü değil: kurum kendi rolünü ekleyebilir. */
export type PersonType = string;

/** Sihirbazın açılışta aldığı bilgiler */
export interface WizardSurvey {
  id: string;
  title: string;
  status: 'draft' | 'scheduled' | 'active' | 'finished' | 'archived';
  version: number;
  questionCount: number;
  privacy: PrivacyMode; // anketin varsayılanı
  threshold: number;
  defaultDays: number; // varsayılan cevaplama süresi
  singleDevice: boolean;
  takeover: 'sms' | 'none';
}

export interface MessageTemplate {
  id: string;
  name: string;
  kind: 'invite' | 'reminder';
  text: string;
}

/** Kanal başına davet şablonu (çok kanallı 6. adım): WhatsApp'ta onaylılar, e-postada konulu */
export interface ChannelTemplate {
  id: string;
  name: string;
  isDefault: boolean;
  subject?: string | null;
  /** E-posta gövdesi / WhatsApp'ta Meta'da onaylı şablon metni */
  body: string;
}

export interface WizardMeta {
  surveys: WizardSurvey[]; // kişinin kendi anketleri (taslaklar uyarıyla gösterilir)
  templates: MessageTemplate[]; // SMS şablonları
  waTemplates: ChannelTemplate[];
  emailTemplates: ChannelTemplate[];
  /** email: kurumun SMTP hesabı (ya da .env yedeği) hazır */
  features: { whatsapp: boolean; smsProvider: boolean; email: boolean };
  /** Şablon seçilmezse giden davet metni (kurumun düzenlediği ya da yerleşik); ekranda başlangıç metni */
  builtin?: { sms: string; email: { subject: string; body: string } };
  canNamed: boolean; // "İsimli gönderim" yetkisi
  myPhoneLast4: string | null; // test gönderimi için
}

/** Kapsam: sekmelerde gösterilecek birimler, gruplar, sayılar */
export interface ScopeUnit {
  id: string;
  name: string;
  parentId: string | null;
  kind: 'org' | 'region' | 'dealer'; // org = şirket içi birim
  people: number; // doğrudan bağlı kişi
}

export interface AudienceScope {
  units: ScopeUnit[];
  groups: { id: string; name: string; kind: 'static' | 'dynamic'; members: number }[];
  total: number; // kapsamdaki herkes
  /** Rol kodu → o rolü taşıyan kişi sayısı (kurumun rol kataloğundan; sabit üçlü değil) */
  byType: Record<string, number>;
}

export interface PersonRow {
  id: string;
  name: string;
  type: PersonType;
  unit: string;
  hasPhone: boolean;
}

/** Kitle tanımı: seçimlerin birleşimi, eksi hariç tutulanlar; kişi türü süzgeci hepsine uygulanır */
export interface AudienceSpec {
  people: string[];
  groups: string[];
  units: string[]; // şirket içi birimler
  withChildren: boolean; // alt birimler dahil
  dealers: string[]; // bölge veya bayi
  dealerMode: 'customers' | 'employees';
  everyone: boolean;
  types: string[]; // rol kodları; boş = tüm roller
  excludePeople: string[];
  excludeGroups: string[];
}

export interface AudiencePreview {
  total: number; // tekil kişi (hariçler düşülmüş)
  sources: { key: 'people' | 'groups' | 'units' | 'dealers' | 'everyone'; label: string; count: number }[];
  duplicates: number; // birden fazla yoldan seçilen
  excluded: number;
  noPhone: number;
  noSms: number; // SMS izni yok
  unreachable: number; // seçilen kanallardan hiçbiriyle ulaşılamayan
  // no_sms: yalnız SMS seçili · no_whatsapp: yalnız WhatsApp · no_consent: ikisi seçili, ikisine de izin yok
  // no_email: yalnız e-posta seçili, adres yok · no_contact: e-posta + telefonlu kanal, ikisi de yok
  unreachableList: { id: string; name: string; reason: 'no_phone' | 'no_sms' | 'no_whatsapp' | 'no_consent' | 'no_email' | 'no_contact' }[];
}

export interface WaveBody {
  surveyId: string;
  name: string;
  audience: AudienceSpec;
  /** Öncelik sırasıyla: ilk eleman ilk denenir */
  channels: Channel[];
  /** sequential (varsayılan): kişi başına tek mesaj · all: uygun her kanaldan, aynı link */
  sendMode?: 'sequential' | 'all';
  /** Kanal başına davet şablonu; boşsa kurum varsayılanı (e-postada o da yoksa yerleşik metin) */
  waTemplateId?: string | null;
  emailTemplateId?: string | null;
  /** Bu gönderim için elle değiştirilmiş e-posta metni; ikisi birlikte dolu/boş, boşsa şablon kullanılır */
  emailSubject?: string | null;
  emailBody?: string | null;
  smsText: string | null;
  startAt: string | null; // null = hemen
  endAt: string;
  reminder: { everyDays: number; maxCount: number; templateId: string } | null;
  privacy: PrivacyMode;
  singleDevice: boolean;
  takeover: 'sms' | 'none';
  draftId?: string; // taslaktan başlatılıyorsa taslak silinir
  /** Tekrarla (Faz 6): gönderim yerine tekrarlama tanımı açılır */
  recurrence?: RecurrenceBody | null;
  /** Sihirbaz durumu: planlı gönderim iptal edilip taslağa dönünce sihirbaz tam dolu açılır */
  wizardState?: unknown;
}

export const wizardApi = {
  meta: () => apiFetch<WizardMeta>('/waves/wizard'),
  scope: () => apiFetch<AudienceScope>('/audience/scope'),
  /** 50'şer sayfa; page 1'den */
  people: (q: string, type?: string, page = 1) =>
    apiFetch<{ items: PersonRow[]; total: number }>(`/audience/people?${new URLSearchParams({ q, ...(type ? { type } : {}), ...(page > 1 ? { page: String(page) } : {}) })}`),
  preview: (spec: AudienceSpec, channels: Channel[]) =>
    apiFetch<AudiencePreview>('/audience/preview', { method: 'POST', body: { spec, channels } }),
  /** Başlatır (hemen) veya planlar. Davet oluşturulamayan kişiler "skipped" olarak döner (kısmi sonuç). */
  create: (body: WaveBody, idempotencyKey: string) =>
    // Tekrarlamada id = ilk dönem gönderimi (hemen başladıysa), yoksa null; recurrenceId dolu
    apiFetch<{ id: string | null; created: number; skipped: number; recurrenceId?: string }>('/waves', { method: 'POST', body, idempotencyKey }),
  /** Sihirbazı taslak olarak saklar (Gönderimler listesinde "Taslak") */
  saveDraft: (state: unknown, id?: string) => apiFetch<{ id: string }>('/waves/drafts', { method: 'POST', body: { id, state } }),
  getDraft: (id: string) => apiFetch<{ id: string; state: unknown }>(`/waves/drafts/${id}`),
  /** Kendi telefonuna tek test SMS'i; sonuçlara karışmaz */
  sendTest: (body: Pick<WaveBody, 'surveyId' | 'smsText'>) => apiFetch<void>('/waves/test', { method: 'POST', body }),
  /** Kendi e-postasına test daveti (aynı saatlik sınır) */
  sendTestEmail: (body: { surveyId: string; emailTemplateId?: string | null; emailSubject?: string | null; emailBody?: string | null }) =>
    apiFetch<void>('/waves/test-email', { method: 'POST', body }),
};
