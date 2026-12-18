// Ayarlar API'si — tasarım 7.9. Admin tüm sekmeleri; "Mesaj şablonlarını yönet" yetkisi olan yalnız Mesaj şablonlarını yönetir.
// Gizli değerler (SMS parolası/API anahtarı) hiçbir zaman geri okunmaz: yalnız "ayarlı mı" ve son 4 hane gelir.
// Her kaydetme sekme bazlıdır ve denetim kaydına önce/sonra farkıyla yazılır.
import { apiFetch } from './client';
import type { Category } from './surveys';

/* ---------- Genel ---------- */
export interface GeneralSettings {
  companyName: string;
  logo: string | null; // açık tema logosu, data: URL (PNG/SVG)
  logoDark: string | null; // koyu tema logosu; yoksa koyu temada da açık logo gösterilir
  language: 'tr'; // yalnız Türkçe
  timezone: string;
  thresholdFloor: number; // eşik alt sınırı (K3): 3–10, varsayılan 5
  photoMaxPerQuestion: number; // fotoğraf sorusunda soru başına en çok fotoğraf: 1–10, varsayılan 3
  supportContact: string; // doldurma ekranının yardım çekmecesinde görünür
  actionsEnabled: boolean; // aksiyon takibi açık mı; kapalıyken action.* izinleri düşer
}

/* ---------- SMS ---------- */
export interface SmsDriver {
  id: string;
  name: string;
  balance: boolean; // bakiye sorgulanabiliyor mu
  devOnly?: boolean; // "Sahte sürücü (log)" yalnız geliştirme ortamında
}

export interface SmsSettings {
  driver: string;
  apiUrl: string;
  username: string;
  secretSet: boolean; // parola/API anahtarı girilmiş mi (değeri gelmez)
  secretLast4: string | null;
  sender: string; // SMS başlığı
  lowBalanceAt: number; // düşük bakiye uyarı eşiği (SMS adedi)
}

export interface SmsStatus {
  connected: boolean;
  lastSuccessAt: string | null;
  balance: number | null; // sağlayıcı destekliyorsa
  errorCode: string | null;
}


/** Kaydetme gövdesi: secret boşsa mevcut değer korunur */
export type SmsBody = Omit<SmsSettings, 'secretSet' | 'secretLast4'> & { secret: string };

/* ---------- E-posta (SMTP) — Faz 5 / 5.7 ---------- */
// Yalnız parola kurma / sıfırlama ve yönetici daveti e-postayla gider (anket daveti gitmez).
// driver: 'smtp' gerçek gönderim · 'log' gönderme (geliştirmede günlüğe).
export interface EmailSettings {
  driver: 'smtp' | 'log';
  host: string;
  port: number;
  security: 'tls' | 'starttls' | 'none';
  username: string; // boşsa kimliksiz SMTP (parola da yok)
  from: string; // gönderen adres
  fromName: string;
  secretSet: boolean;
  secretLast4: string | null;
  /** panel: Ayarlar'daki hesap · env: sunucunun .env yedeği (parola panele gelmez) · none: ikisi de yok */
  source: 'panel' | 'env' | 'none';
}
/** Kaydetme gövdesi: secret boşsa mevcut değer korunur */
export type EmailBody = Omit<EmailSettings, 'secretSet' | 'secretLast4' | 'source'> & { secret: string };

/* ---------- Mesaj şablonları ---------- */
export type TemplateKind = 'invite' | 'reminder' | 'takeover';
export interface MessageTemplateFull {
  id: string;
  name: string;
  kind: TemplateKind;
  channel: TemplateChannel;
  text: string;
  corporate: boolean; // kurumsal: herkes kullanır; değilse yalnız sahibi
  isDefault: boolean; // türünün varsayılanı
  updatedAt: string;
  updatedBy: string;
  /** WhatsApp şablonu (sunucu 5.10c): Meta'daki ad + dil; onay Meta'dan okunur. SMS'te null. Ekran 5.11. */
  waTemplateName?: string | null;
  waLang?: string | null;
  waApproval?: 'approved' | 'pending' | 'rejected' | 'not_found' | null; // not_found: Meta'da bu ad + dilde şablon yok
  /** E-posta şablonunda konu (çok kanallı 5. adım); diğerlerinde null */
  subject?: string | null;
}
/** Şablon kanalı: e-posta yalnız davet ve hatırlatma (devralma kodu SMS) */
export type TemplateChannel = 'sms' | 'whatsapp' | 'email';
export type MessageTemplateBody = Pick<MessageTemplateFull, 'name' | 'kind' | 'channel' | 'text' | 'corporate'> & {
  waTemplateName?: string;
  waLang?: string;
  subject?: string;
};

/** Ayarlar → WhatsApp (sunucu 5.9c/5.10b). Erişim anahtarı geri okunmaz, yalnız son 4 hanesi. */
export interface WhatsappSettings {
  enabled: boolean;
  /** Meta hesabı kayıtlı mı (yoksa canlıda WhatsApp kullanılmaz) */
  connected: boolean;
  phoneNumberId: string;
  apiVersion: string;
  /** WhatsApp Business hesap kimliği: şablon onayı Meta'dan bununla sorulur */
  wabaId: string;
  tokenSet: boolean;
  tokenLast4: string | null;
  lastSuccessAt: string | null;
  lastErrorCode: string | null;
  /** Webhook (Meta durum bildirimleri). Meta hesabı yoksa null. */
  webhook: WhatsappWebhook | null;
}
/** Uygulama anahtarı geri okunmaz, yalnız son 4 hanesi. url null = site adresi ayarlı değil. */
export interface WhatsappWebhook {
  url: string | null;
  verifyToken: string | null;
  appSecretSet: boolean;
  appSecretLast4: string | null;
  lastWebhookAt: string | null;
}
/** Kaydetme: phoneNumberId verilmezse yalnız aç/kapa; token boşsa eskisi korunur */
export interface WhatsappBody {
  enabled: boolean;
  phoneNumberId?: string;
  apiVersion?: string;
  wabaId?: string;
  token?: string;
  /** Meta uygulama anahtarı; boşsa eskisi korunur */
  appSecret?: string;
}
/** Bağlantı denemesi (mesaj göndermez) */
export type WhatsappTestResult =
  | { ok: true; phone: string; name: string; quality: string | null; errorCode: null }
  | { ok: false; errorCode: string };

/* ---------- Doldurma ekranı ---------- */
export interface FillScreenSettings {
  welcome: string;
  thanks: string;
  logoPosition: 'left' | 'center' | 'hidden';
}

/* ---------- Saklama ---------- */
export type RetentionKind = 'people' | 'users' | 'surveys' | 'responses' | 'audit';
export type RetentionSettings = Record<RetentionKind, number>; // 0 = süresiz; diğer değerler gün cinsinden.
export interface UpcomingPurge {
  kind: RetentionKind;
  label: string; // kayıt adı ("Yemekhane Anketi — Eylül 2025", "12 pasif kişi")
  count: number;
  purgeAt: string;
}

/* ---------- Rapor etiketleri ---------- */
export interface ReportTag {
  id: string;
  name: string;
  active: boolean;
  questionCount: number; // bu etiketi kullanan soru sayısı
}

/* ---------- Anket kategorileri ---------- */
export interface CategoryAdmin extends Category {
  active: boolean;
  builtIn: boolean; // hazır şablon kategorisi: pasife alınamaz
  surveyCount: number;
  templateCount: number;
  createdBy: string;
}

/* ---------- Olay kaynağı (Excel ile işlem listesi) ---------- */
export interface EventImportRow {
  phone: string;
  name: string;
  dealer: string; // bayi adı veya kodu
  date: string; // YYYY-AA-GG
  type?: string; // işlem türü adı (Excel'de tür sütunu eşlendiyse)
  attributes?: Record<string, string>; // ek alanlar: alan kodu → ham değer
}
export interface EventImportResult {
  accepted: number;
  skipped: { row: number; reason: 'no_phone' | 'unknown_dealer' | 'bad_date' | 'duplicate' | 'no_type' | 'bad_type' | 'dealer_failed' }[];
  matchedRules: number; // olayı işleyen aktif kural sayısı
  fieldIssues?: { row: number; field: string }[]; // geçersiz ek alan değeri (olay yine açılır)
  newDealers?: number; // yüklemede açılan yeni bayi sayısı
}
/** Dosyada bulunup sistemde olmayan bayi: kaç satırda geçtiği ve benzer bayi önerisi */
export interface UnknownDealer {
  name: string;
  rows: number;
  suggestion: { id: string; name: string } | null;
}
/** Bulunamayan bayi kararları: dosyadaki ad → mevcut bayi kimliği | 'new' | 'skip' */
export interface DealerChoices {
  decisions: Record<string, string>;
  parentId?: string; // 'new' bayiler bu birimin altına
  typeId?: string; // bayi gibi davranan tür
}
/** Satırlarda tanınmayan yeni işlem türü ya da kararsız bayi var: onay gelene kadar hiçbir şey yazılmaz */
export interface EventImportConfirm {
  needsConfirm: true;
  newTypes: string[];
  unknownDealers?: UnknownDealer[];
}
export type EventImportReply = EventImportResult | EventImportConfirm;

/** Kurumun özel işlem türü (yalnız özel olanlar listelenir) */
export interface CustomEventType {
  id: string;
  code: string;
  label: string;
  ruleCount: number;
  eventCount: number;
}

/** Olay alanı kayıt defteri: kuruma ait ek alanlar (kodu sabit, tür değişmez) */
export type EventFieldKind = 'text' | 'number' | 'date' | 'choice';
export interface EventField {
  id: string;
  code: string;
  label: string;
  kind: EventFieldKind;
  choices: string[];
  eventCount: number; // değeri taşıyan olay sayısı (bilgi; silmeyi engellemez)
  inMessages: boolean; // mesajda {kod} değişkeni olarak kullanılabilir (varsayılan kapalı; hassas alan sızmasın)
}

/** Mesaj yer tutucuları: temel değişkenler + mesaja açık olay alanları, sabit örnek değerleriyle */
export interface PlaceholderList {
  base: { key: string; sample: string }[];
  eventFields: { code: string; label: string; sample: string }[];
}

export const settingsApi = {
  general: () => apiFetch<GeneralSettings>('/settings/general'),
  saveGeneral: (body: GeneralSettings) => apiFetch<GeneralSettings>('/settings/general', { method: 'PUT', body }),

  smsDrivers: () => apiFetch<SmsDriver[]>('/settings/sms/drivers'),
  sms: () => apiFetch<SmsSettings>('/settings/sms'),
  saveSms: (body: SmsBody) => apiFetch<SmsSettings>('/settings/sms', { method: 'PUT', body }),
  smsStatus: () => apiFetch<SmsStatus>('/settings/sms/status'),
  /** Test SMS'i: sonuç satırı ("İletildi, 1,2 sn") ya da hata kodu */
  smsTest: (phone: string) => apiFetch<{ ok: boolean; ms: number; errorCode: string | null }>('/settings/sms/test', { method: 'POST', body: { phone } }),
  email: () => apiFetch<EmailSettings>('/settings/email'),
  saveEmail: (body: EmailBody) => apiFetch<EmailSettings>('/settings/email', { method: 'PUT', body }),
  /** Deneme e-postası: sonuç süresi ya da hata kodu (AUTH_FAILED, CONNECTION_FAILED …) */
  emailTest: (to: string) => apiFetch<{ ok: boolean; ms: number; errorCode: string | null }>('/settings/email/test', { method: 'POST', body: { to } }),

  whatsapp: () => apiFetch<WhatsappSettings>('/settings/whatsapp'),
  saveWhatsapp: (body: WhatsappBody) => apiFetch<WhatsappSettings>('/settings/whatsapp', { method: 'PUT', body }),
  whatsappTest: () => apiFetch<WhatsappTestResult>('/settings/whatsapp/test', { method: 'POST' }),

  fill: () => apiFetch<FillScreenSettings>('/settings/fill'),
  saveFill: (body: FillScreenSettings) => apiFetch<FillScreenSettings>('/settings/fill', { method: 'PUT', body }),

  retention: () => apiFetch<RetentionSettings>('/settings/retention'),
  saveRetention: (body: RetentionSettings) => apiFetch<RetentionSettings>('/settings/retention', { method: 'PUT', body }),
  upcomingPurges: () => apiFetch<UpcomingPurge[]>('/settings/retention/upcoming'),

  /** historyOnly: yalnız geçmiş olarak kaydet — olay sayılır (kaçıncı tekrar, K17) ama anket gönderilmez */
  /** eventType boşsa her satırda type olmalı; yeni türler için önce needsConfirm döner (en çok 50 özel tür: 422 types=limit) */
  /** dealers: bulunamayan bayiler için kararlar (yoksa önce needsConfirm + unknownDealers döner) */
  importEvents: (eventType: string | undefined, rows: EventImportRow[], historyOnly = false, confirmNewTypes = false, dealers?: DealerChoices) =>
    apiFetch<EventImportReply>('/settings/events/import', {
      method: 'POST',
      body: {
        eventType: eventType || undefined, rows, historyOnly, confirmNewTypes,
        ...(dealers ? { dealerDecisions: dealers.decisions, newDealerParentId: dealers.parentId, newDealerTypeId: dealers.typeId } : {}),
      },
    }),
};

/** Özel işlem türleri: ad değişir, kullanımdaki tür silinmez (409) */
export interface EventOverview {
  code: string;
  label: string;
  count: number;
  lastAt: string;
  fields: string[];
  archived: boolean;
  rules: {
    id: string; own: boolean; name: string; title: string | null; status: 'active' | 'paused' | 'draft';
    pauseReason: 'manual' | 'permission' | 'anonymous' | null; pausedAt: string | null; pausedBy: string | null;
  }[];
}

export const eventTypesApi = {
  archive: (code: string, archived: boolean) => apiFetch<void>(`/settings/event-types/${encodeURIComponent(code)}/archive`, { method: 'PATCH', body: { archived } }),
  overview: () => apiFetch<EventOverview[]>('/settings/event-types/overview'),
  list: () => apiFetch<CustomEventType[]>('/settings/event-types'),
  rename: (id: string, label: string) => apiFetch<CustomEventType>(`/settings/event-types/${id}`, { method: 'PATCH', body: { label } }),
  remove: (id: string) => apiFetch<void>(`/settings/event-types/${id}`, { method: 'DELETE' }),
};

/** Olay alanları: 422 {label|kind|choices|fields:'limit'}, 409 ad çakışması */
export const eventFieldsApi = {
  list: () => apiFetch<EventField[]>('/settings/event-fields'),
  create: (body: { label: string; kind: EventFieldKind; choices?: string[]; inMessages?: boolean }) => apiFetch<EventField>('/settings/event-fields', { method: 'POST', body }),
  update: (id: string, body: { label?: string; choices?: string[]; inMessages?: boolean }) => apiFetch<EventField>(`/settings/event-fields/${id}`, { method: 'PATCH', body }),
  remove: (id: string) => apiFetch<void>(`/settings/event-fields/${id}`, { method: 'DELETE' }),
};

/** Otomatik aksiyon kuralı: koşul gerçekleşince aksiyon açılır, yönlendirme tablosu sorumluyu seçer (ilk uyan kazanır) */
export type ActionRuleCondition =
  | { kind: 'low_score'; threshold: number }
  | { kind: 'follow_up_yes' }
  /** toplu: birimin soru puanı eşiğin altında ve en az minN cevap (göç 065) */
  | { kind: 'report_low_score'; threshold: number; minN: number; lineage: string };
export type ActionRouteMatch = { kind: 'default' } | { kind: 'field'; field: string; value: string } | { kind: 'unit'; unitId: string };
export type ActionRouteTargetKind = 'user' | 'unit_manager' | 'respondent_unit_manager' | 'field_person';
export interface ActionRoute {
  match: ActionRouteMatch;
  targetKind: ActionRouteTargetKind;
  targetUserId: string | null;
  targetUnitId: string | null;
  targetField: string | null; // field_person: değeri kullanıcının e-postası olan olay alanı kodu
}
export interface ActionRuleBody {
  surveyId: string;
  name: string;
  status: 'active' | 'paused';
  condition: ActionRuleCondition;
  titleTpl: string;
  descTpl: string | null;
  priority: 'low' | 'medium' | 'high';
  dueDays: number;
  routes: ActionRoute[]; // sıralı; SON satır match.kind='default' olmalı (422 default)
}
export interface ActionRule extends ActionRuleBody { id: string }
/** 409 ad çakışması; 422 {name|survey|condition|title|priority|dueDays|routes|default|target} */
export const actionRulesApi = {
  list: () => apiFetch<ActionRule[]>('/settings/action-rules'),
  create: (body: ActionRuleBody) => apiFetch<ActionRule>('/settings/action-rules', { method: 'POST', body }),
  update: (id: string, body: ActionRuleBody) => apiFetch<ActionRule>(`/settings/action-rules/${id}`, { method: 'PUT', body }),
  remove: (id: string) => apiFetch<void>(`/settings/action-rules/${id}`, { method: 'DELETE' }),
};

/** Portal bağlantısı: aksiyon açılınca portalda talep açılır, portalda kapanınca aksiyon da kapanır */
export interface PortalSettings {
  configured: boolean;
  driver: 'sandbox' | 'http'; // sandbox = sahte portal (deneme), http = gerçek portal
  baseUrl: string | null;
  createPath: string;
  statusPath: string; // {id} talep kimliği yerine geçer
  authKind: 'none' | 'bearer' | 'header';
  authHeader: string | null;
  secretSet: boolean;
  secretLast4: string | null;
  webhookSecretSet: boolean;
  webhookLast4: string | null;
  webhookUrl: string | null;
  enabled: boolean;
  pollEnabled: boolean; // webhook gelmezse yedek: portala sorarak kapanışı yakala
  closedStatuses: string[]; // portalın "kapandı" saydığı durum adları (küçük harf)
}
export interface PortalBody {
  driver: 'sandbox' | 'http';
  baseUrl: string | null;
  createPath: string;
  statusPath: string;
  authKind: 'none' | 'bearer' | 'header';
  authHeader: string | null;
  secret?: string; // boşsa mevcut korunur
  enabled: boolean;
  pollEnabled: boolean;
  closedStatuses?: string[]; // gönderilmezse mevcut korunur; 1-20 eleman, her biri 1-40 karakter
  rotateWebhookSecret?: boolean;
}
/** 422 {baseUrl|statusPath|authHeader|secret|closedStatuses}; webhookSecret yalnız üretildiği yanıtta bir kez döner */
export const portalApi = {
  get: () => apiFetch<PortalSettings>('/settings/portal'),
  save: (body: PortalBody) => apiFetch<PortalSettings & { webhookSecret: string | null }>('/settings/portal', { method: 'PUT', body }),
  /** Sahte portalda "talep portalda kapandı" benzetimi (aksiyon no) */
  sandboxClose: (actionId: string) => apiFetch<void>(`/settings/portal/sandbox/${actionId}/close`, { method: 'POST' }),
};

/** Kuralsız otomatik aksiyon (göç 067): tek anahtar; 422 {threshold|minN} */
export interface AutoActionSettings { enabled: boolean; threshold: number; minN: number }
export const autoActionsApi = {
  get: () => apiFetch<AutoActionSettings>('/settings/auto-actions'),
  save: (body: AutoActionSettings) => apiFetch<AutoActionSettings>('/settings/auto-actions', { method: 'PUT', body }),
};

/** Dış API anahtarı (göç 066). Anahtarın kendisi yalnız oluşturulduğu yanıtta bir kez döner. */
export type ApiKeyScope = 'events:write' | 'actions:read' | 'actions:write' | 'units:write';
export interface ApiKeyItem {
  id: string; name: string; prefix: string; scopes: ApiKeyScope[]; createdAt: string;
  expiresAt: string | null; revokedAt: string | null; lastUsedAt: string | null;
}
export interface ApiKeyBody { name: string; scopes: ApiKeyScope[]; expiresAt?: string | null }
/** 422 {name|scopes|expiresAt}; 404 iptalde bulunamadı */
export const apiKeysApi = {
  list: () => apiFetch<{ items: ApiKeyItem[] }>('/settings/api-keys'),
  create: (body: ApiKeyBody) => apiFetch<{ id: string; key: string; name: string; prefix: string; scopes: ApiKeyScope[] }>('/settings/api-keys', { method: 'POST', body }),
  revoke: (id: string) => apiFetch<void>(`/settings/api-keys/${id}`, { method: 'DELETE' }),
};

/** Yerleşik (koddaki) davet / hatırlatma metni ve kurumun düzenlediği karşılığı */
export interface BuiltinMessage {
  channel: 'sms' | 'email';
  kind: 'invite' | 'reminder';
  /** koddaki metin (yer tutuculu); e-postada subject da dolu */
  default: { subject?: string; body: string };
  /** kurumun düzenlemesi; yoksa null (varsayılan kullanılır) */
  custom: { subject?: string; body: string } | null;
}
/** subject yalnız e-postada (zorunlu) */
export interface BuiltinMessageBody { subject?: string; body: string }

/** Mesaj yer tutucuları ve örnekleri (şablon ekranı yetkisi: messageTemplates.manage) */
export const placeholdersApi = {
  list: () => apiFetch<PlaceholderList>('/settings/placeholders'),
};

/**
 * Yerleşik metinler (messageTemplates.manage). Sıra: gönderimin şablonu → kurum varsayılan şablonu →
 * burada düzenlenen metin → koddaki metin.
 * 422 {body|subject: required | tooLong | linkRequired | unknownPlaceholder:x}; kanal/tür yanlışsa 404.
 */
export const builtinMessagesApi = {
  list: () => apiFetch<BuiltinMessage[]>('/settings/builtin-messages'),
  save: (channel: BuiltinMessage['channel'], kind: BuiltinMessage['kind'], body: BuiltinMessageBody) =>
    apiFetch<BuiltinMessage>(`/settings/builtin-messages/${channel}/${kind}`, { method: 'PUT', body }),
  /** Varsayılana dön: düzenlenmiş metin silinir */
  reset: (channel: BuiltinMessage['channel'], kind: BuiltinMessage['kind']) =>
    apiFetch<void>(`/settings/builtin-messages/${channel}/${kind}`, { method: 'DELETE' }),
};

export const messageTemplatesApi = {
  list: () => apiFetch<MessageTemplateFull[]>('/message-templates'),
  create: (body: MessageTemplateBody) => apiFetch<MessageTemplateFull>('/message-templates', { method: 'POST', body }),
  update: (id: string, body: MessageTemplateBody) => apiFetch<MessageTemplateFull>(`/message-templates/${id}`, { method: 'PUT', body }),
  /** Varsayılan şablon silinemez (409 TEMPLATE_DEFAULT) */
  remove: (id: string) => apiFetch<void>(`/message-templates/${id}`, { method: 'DELETE' }),
  setDefault: (id: string) => apiFetch<void>(`/message-templates/${id}/default`, { method: 'POST' }),
  /** Varsayılanlığı kaldırır; şablon silinebilir hale gelir */
  clearDefault: (id: string) => apiFetch<void>(`/message-templates/${id}/default`, { method: 'DELETE' }),
  /** WhatsApp şablonunun onay durumunu Meta'dan yeniden sorar */
  waStatus: (id: string) => apiFetch<MessageTemplateFull>(`/message-templates/${id}/wa-status`, { method: 'POST' }),
};

export const reportTagsApi = {
  list: () => apiFetch<ReportTag[]>('/report-tags'),
  create: (name: string) => apiFetch<ReportTag>('/report-tags', { method: 'POST', body: { name } }),
  update: (id: string, body: { name: string; active: boolean }) => apiFetch<ReportTag>(`/report-tags/${id}`, { method: 'PUT', body }),
};

export const categoryAdminApi = {
  list: () => apiFetch<CategoryAdmin[]>('/settings/categories'),
  update: (id: string, body: { name: string; color: Category['color'] }) => apiFetch<CategoryAdmin>(`/settings/categories/${id}`, { method: 'PUT', body }),
  /** Kaynaktaki anket ve şablonlar hedefe taşınır, kaynak pasife alınır */
  merge: (sourceId: string, targetId: string) => apiFetch<{ moved: number }>(`/settings/categories/${sourceId}/merge`, { method: 'POST', body: { targetId } }),
  setActive: (id: string, active: boolean) => apiFetch<void>(`/settings/categories/${id}/active`, { method: 'POST', body: { active } }),
};
