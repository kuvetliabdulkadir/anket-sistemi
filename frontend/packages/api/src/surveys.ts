// Anket oluşturucunun API'si: anketler, kategoriler, şablonlar, soru bankası, Excel içe aktarma.
// Tasarım belgesi bölüm 5 ve 10. Yalnız kişinin KENDİ anketleri döner (K2).
import { apiFetch } from './client';
import type { PrivacyMode, Question, Section } from './types';

/* ---------- Kategori ---------- */

/** Anket kategorisi: ortak etiket listesi. Renk = kategori noktası/şeridi için renk kodu (hex). */
export interface Category {
  id: string;
  name: string;
  color: string; // hex renk kodu, ör. '#6b9bd1' (hazır palet CATEGORY_COLORS ya da serbest seçim)
  active?: boolean; // false: yeni ankette seçilemez, eski anketlerde görünmeye devam eder (Ayarlar → Anket kategorileri)
}

/** Yeni kategori penceresindeki hazır renkler. İlk 6'sı grafik paletiyle aynı; serbest seçimde herhangi bir hex de kullanılabilir. */
export const CATEGORY_COLORS = [
  '#d6b092', '#6b9bd1', '#4caf7d', '#e0a458', '#a78bcf', '#d9534f',
  '#e07a9c', '#4bb8c4', '#8c7ae6', '#b5894a', '#6fae4f', '#c05b8c',
] as const;

/* ---------- Anket ---------- */

export type SurveyStatus = 'draft' | 'scheduled' | 'active' | 'finished' | 'archived';

/** Anket ayarları (tasarım 5.2) */
export interface SurveySettings {
  privacy: PrivacyMode; // varsayılan mod; gönderimde son kez değişebilir
  threshold: number; // sonuç eşiği (alt sınır Ayarlar'dan, en çok 50)
  refreshEvery: number; // anonimde sonuçlar kaç yeni cevapta bir güncellenir (K7)
  layout: 'question' | 'section';
  showProgress: boolean;
  showNumbers: boolean;
  autoAdvance: boolean;
  showReview: boolean;
  defaultDays: number; // varsayılan cevaplama süresi (gün)
  estimatedMinutes: number | null; // null = otomatik hesapla
  singleDevice: boolean; // aynı anda tek cihaz
  takeover: 'sms' | 'none'; // başka cihazdan devralma
}

/** Editörün açtığı anket (taslak veya yayındaki sürüm) */
export interface SurveyDraft {
  id: string;
  title: string;
  subtitle: string;
  categoryId: string | null;
  status: SurveyStatus;
  version: number; // sürüm numarası
  published: boolean; // bu sürüm yayında mı (yayındaysa değiştirilemez)
  etag: string; // çakışma kontrolü: başka pencerede değiştiyse kayıt 409 döner
  welcomeText: string;
  thankYouText: string;
  settings: SurveySettings;
  sections: Section[];
  updatedAt: string;
}

/** Liste satırı */
export interface SurveySummary {
  id: string;
  title: string;
  categoryId: string | null;
  status: SurveyStatus;
  version: number;
  questionCount: number;
  privacy: PrivacyMode;
  /**
   * Katılım (tamamlanan / davet). Taslakta null.
   * Anonim ankette eşik altındaysa sunucu sayıları HİÇ göndermez: null + locked=true (K16).
   */
  participation: { invited: number; completed: number } | null;
  locked: boolean; // sonuçlar eşik altında (anonim)
  deadline: string | null; // aktif/planlı gönderimin son günü
  scheduledAt: string | null; // planlıysa gönderim zamanı
  createdAt: string;
  updatedAt: string;
}

/** Yeni anketin kaynağı (yeni anket penceresi) */
export type SurveySource =
  | { kind: 'blank' }
  | { kind: 'template'; templateId: string }
  | { kind: 'copy'; surveyId: string } // yalnız kendi anketi
  | { kind: 'import'; importId: string }; // önizlemesi onaylanmış Excel dosyası

export interface CreateSurveyBody {
  title: string;
  categoryId: string | null;
  source: SurveySource;
  /** Rapor erişimi; verilmezse standart */
  reportAccess?: ReportAccessMode;
}

/**
 * Rapor erişimi (göç 075). standard: rapor izni + birim kapsamı (bugünkü kural).
 * restricted: yalnız anketi oluşturan ve listedekiler (onlar da kendi birim kapsamıyla);
 * tüm birimlere yetkili yönetici ve süper yönetici de bu kurala tabidir. Yalnız sahip değiştirir.
 */
export type ReportAccessMode = 'standard' | 'restricted';
export interface ReportViewer {
  id: string;
  name: string;
  email: string | null;
}
export interface ReportAccess {
  mode: ReportAccessMode;
  viewers: ReportViewer[];
}

/** Kayıt sonucu: yeni etag ve kayıt saati */
export interface SaveResult {
  etag: string;
  savedAt: string;
}

/** Kaydedilen içerik (kimlik, durum ve sürüm sunucuda) */
export type DraftContent = Pick<
  SurveyDraft,
  'title' | 'subtitle' | 'categoryId' | 'welcomeText' | 'thankYouText' | 'settings' | 'sections'
>;

/* ---------- Şablon ---------- */

export interface TemplateSummary {
  id: string;
  name: string;
  description: string;
  categoryId: string | null;
  scope: 'corporate' | 'mine'; // herkese açık / yalnız sahibi görür (19 Kasım kararı)
  owned: boolean; // sahibi ben miyim: düzenle ve herkese aç yalnız sahibinde
  questionCount: number;
  estimatedMinutes: number;
  suggestedPrivacy: PrivacyMode;
}

/** Şablonun içeriği: sorular + önizleme için karşılama/teşekkür metni ve ayarlar */
export interface TemplateDetail extends TemplateSummary {
  sections: Section[];
  welcomeText: string;
  thankYouText: string;
  settings: SurveySettings;
}

/** Şablon bilgileri (soruları değiştirmek için: şablonla anket başlat → düzenle → yeniden kaydet) */
export interface TemplateInfo {
  name: string;
  description: string;
  categoryId: string | null;
}

/* ---------- Soru bankası ---------- */

export interface LibraryItem {
  id: string;
  question: Question; // kimliği eklenince yenilenir
  scope: 'corporate' | 'mine';
}

/* ---------- Excel'den soru içe aktarma ---------- */

/** Satır hatası: kod Türkçe metne arayüzde çevrilir */
export interface ImportRowError {
  row: number; // Excel satır numarası
  code: 'TYPE_UNKNOWN' | 'TEXT_EMPTY' | 'OPTIONS_MISSING' | 'SCALE_INVALID';
  value?: string;
}

export interface ImportPreview {
  importId: string;
  fileName: string;
  sectionCount: number;
  questionCount: number; // içe alınabilecek soru sayısı
  sample: { section: string; text: string; type: Question['type'] }[]; // ilk satırlar
  errors: ImportRowError[]; // hatalı satırlar içe alınmaz
}

/* ---------- Varsayılanlar ---------- */

/** Sunucudaki genel ayarlardan oluşturucunun ihtiyaç duyduğu değerler */
export interface SurveyMeta {
  thresholdFloor: number; // eşik alt sınırı (Admin, Ayarlar → Genel; K3)
  thresholdMax: number;
  reportTags: string[]; // rapor etiketleri (boyut/tema)
  photoMax?: number; // soru başına en çok fotoğraf (Ayarlar → Genel), 1–10
}

/* ---------- İstekler ---------- */

export const surveysApi = {
  /** Kişinin kendi anketleri */
  list: () => apiFetch<SurveySummary[]>('/surveys'),
  get: (id: string) => apiFetch<SurveyDraft>(`/surveys/${id}`),
  create: (body: CreateSurveyBody) => apiFetch<{ id: string }>('/surveys', { method: 'POST', body }),
  /** Taslağın tamamını kaydeder; etag eskiyse 409 SURVEY_CONFLICT */
  saveDraft: (id: string, content: DraftContent, etag: string) =>
    apiFetch<SaveResult>(`/surveys/${id}/draft`, { method: 'PUT', body: { ...content, etag } }),
  publish: (id: string) => apiFetch<SurveyDraft>(`/surveys/${id}/publish`, { method: 'POST' }),
  newVersion: (id: string) => apiFetch<SurveyDraft>(`/surveys/${id}/new-version`, { method: 'POST' }),
  /** Rapor erişimi: yalnız anketin sahibi okur/değiştirir (başkasına 404) */
  reportAccess: (id: string) => apiFetch<ReportAccess>(`/surveys/${id}/report-access`),
  saveReportAccess: (id: string, body: { mode: ReportAccessMode; viewerIds: string[] }) =>
    apiFetch<ReportAccess>(`/surveys/${id}/report-access`, { method: 'PUT', body }),
  /** Listeye eklenebilecek kişiler: rapor görme izni olan etkin kullanıcılar (en çok 50) */
  reportAccessCandidates: (id: string, q: string) =>
    apiFetch<{ items: ReportViewer[] }>(`/surveys/${id}/report-access/candidates?q=${encodeURIComponent(q)}`),
  /** Yalnız MSW denemesi. Gerçek API soru aktarımını desteklemiyor. */
  importQuestions: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return apiFetch<ImportPreview>('/surveys/import-questions', { method: 'POST', body: form });
  },
};

export const categoriesApi = {
  list: () => apiFetch<Category[]>('/survey-categories'),
  /** Aynı ad varsa 409 CATEGORY_EXISTS (fields.existingId = mevcut kategori) */
  create: (body: { name: string; color: Category['color'] }) =>
    apiFetch<Category>('/survey-categories', { method: 'POST', body }),
};

export const templatesApi = {
  list: () => apiFetch<TemplateSummary[]>('/templates'),
  /** Şablonun içeriği (editörde "Şablondan başla" ile mevcut ankete eklenir; Şablonlar'da önizlenir) */
  get: (id: string) => apiFetch<TemplateDetail>(`/templates/${id}`),
  createFromSurvey: (body: { surveyId: string } & TemplateInfo) =>
    apiFetch<TemplateSummary>('/templates', { method: 'POST', body }),
  /** Yalnız sahibi. Aynı adda şablon varsa 409 TEMPLATE_EXISTS */
  update: (id: string, body: TemplateInfo) => apiFetch<TemplateSummary>(`/templates/${id}`, { method: 'PUT', body }),
  /** Sahibi; herkese açık şablonda süper yönetici de */
  remove: (id: string) => apiFetch<void>(`/templates/${id}`, { method: 'DELETE' }),
  /** Sahibi: şablonu herkese açar (kurumdaki herkes görür ve kullanır) */
  promote: (id: string) => apiFetch<TemplateSummary>(`/templates/${id}/promote`, { method: 'POST' }),
  /** Sahibi ya da (herkese açıksa) süper yönetici: yalnız sahibine görünür yapar.
   *  Başkasınınkini gizleyen süper yöneticiye gövde dönmez (204): artık göremez. */
  makePrivate: (id: string) => apiFetch<TemplateSummary | undefined>(`/templates/${id}/make-private`, { method: 'POST' }),
};

export const libraryApi = {
  list: () => apiFetch<LibraryItem[]>('/library'),
  create: (question: Question) => apiFetch<LibraryItem>('/library', { method: 'POST', body: { question } }),
};

export const metaApi = {
  survey: () => apiFetch<SurveyMeta>('/meta/survey'),
  /** Düzenleyicide "+ Yeni etiket": aynı sayılan (Türkçe karakter / harf büyüklüğü) varsa o döner (existed). */
  addReportTag: (name: string) =>
    apiFetch<{ name: string; existed: boolean }>('/meta/report-tags', { method: 'POST', body: { name } }),
};

/** Yalnız MSW denemesinde sunulan Excel soru şablonu */
export const QUESTION_IMPORT_SAMPLE_URL = '/api/surveys/import-questions/sample';
