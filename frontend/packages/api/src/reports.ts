// Raporlar API'si — tasarım 7.5. Yalnız kişinin KENDİ anketlerinin raporu (K2).
// Gizlilik sunucuda uygulanır, ekran yalnız gelen veriyi çizer:
//   - anonimde eşik altındaysa (kilitli) hiçbir sonuç ve katılım sayısı gelmez (K16)
//   - anonim sonuçlar her N yeni cevapta bir güncellenen anlık görüntüden gelir (K7)
//   - kırılımlarda eşik altı grup ve tamamlayıcı hücre gizlenir; anonimde kişi bazında cevap hiç gelmez (K17)
//   - İSİMLİ ankette kişi bazlı döküm özel izinle açılır ve her açılış loglanır; anonimde bu uçlar hiç çalışmaz
//   - yorumlar maskeli gelir ([İSİM], [TELEFON]); ham hali özel izinle ve her açılış loglanır
import { apiFetch } from './client';
import type { SurveyStatus } from './surveys';
import type { PrivacyMode, QuestionType, UploadKind } from './types';

/* ---------- Liste ---------- */

export type ReportStatus = Extract<SurveyStatus, 'active' | 'finished' | 'archived'>;
export type ReportPeriod = 'all' | '30d' | '90d' | 'year';

export interface ReportListQuery {
  status: ReportStatus | 'all';
  period?: ReportPeriod; // gönderim başlangıcına göre
  categoryId?: string;
}

export interface ReportListItem {
  surveyId: string;
  title: string;
  categoryId: string | null;
  status: ReportStatus;
  privacy: PrivacyMode;
  start: string | null; // ilk gönderimin başlangıcı
  end: string | null; // son gün
  /** Kilitliyken null (sayı yok, K16) */
  participation: { invited: number; completed: number } | null;
  locked: boolean;
  waveCount: number;
  updatedAt: string | null; // sonuçların son güncellenmesi
}

/* ---------- Özet ---------- */

export interface ReportWave {
  id: string;
  name: string;
  /** Anonimde ayrı görünüm yalnız TÜM gönderimler eşik üstündeyse açılır (fark alınarak kilitli dalga bulunmasın diye) */
  selectable: boolean;
}

export interface KpiValue {
  value: number;
  previous: number | null; // önceki gönderim (aynı anket)
}

export interface ReportSummary {
  surveyId: string;
  title: string;
  subtitle: string;
  privacy: PrivacyMode;
  status: ReportStatus;
  threshold: number;
  waves: ReportWave[];
  waveId: string | null; // null = tüm gönderimler
  locked: boolean;
  /** Kilitliyken yalnız teslim sayıları görünür */
  delivery: { sent: number; delivered: number };
  participation: { invited: number; completed: number } | null;
  /** Anonimde anlık görüntü: kaç cevapla, ne zaman, kaç yeni cevapta yenilenecek. İsimlide null (canlı). */
  /**
   * nextIn null: parti sınırı var (limit: kapsamlı izleyici 'scope', çok gönderimli anket 'wave');
   * kesin sayı yerine açıklama gösterilir
   */
  snapshot: { count: number; at: string; nextIn: number | null; limit?: 'scope' | 'wave' | null } | null;
  kpis: {
    participationRate: number;
    average: KpiValue | null; // ölçek sorularının ortalaması (1–5)
    nps: KpiValue | null; // NPS sorusu varsa
    positive: KpiValue | null; // 4–5 cevap oranı (%)
  } | null;
  /**
   * Dönem dönem puan (Faz 6): gönderim başına, son 12. Tek gönderimde, kilitliyken ya da anonimde bir
   * dönem eşik altıyken null (toplamdan farkla bulunmasın). Eşik altı dönemde n / puan null.
   */
  periods?: { id: string; name: string; startAt: string | null; n: number | null; average: number | null; nps: number | null }[] | null;
  /** Günlük katılım; anonimde eşik altı günler birleşik gelir (from–to aralığı) */
  daily: { from: string; to: string; count: number }[];
  /** Rapor etiketlerine (yoksa bölümlere) göre ortalama puan (1–5) */
  dimensions: { label: string; avg: number; questions: number }[];
  dimensionSource: 'tag' | 'section';
  hasComments: boolean;
  canExport: boolean;
  canRawComments: boolean;
  /** Kişiler sekmesi: yalnız isimli ankette ve "Kişi bazlı döküm" yetkisiyle true */
  canRespondents: boolean;
  /** Soru kartında "Kim ne cevap verdi": yalnız isimli ankette ve "Soru bazlı döküm" yetkisiyle true */
  canQuestionRespondents: boolean;
  /** Rapor erişimini yönetebilir mi: anket sahibi ya da süper yönetici */
  canManageAccess: boolean;
  /** Bakan kişi anketin sahibi mi (sahip erişimi anket sayfasında yönetir) */
  isOwner: boolean;
}

/* ---------- Sorular ---------- */

export interface ChoiceCount {
  id: string;
  label: string;
  count: number;
  pct: number; // cevaplayanlara göre yüzde
}

export type QuestionData =
  | { kind: 'choice'; multi: boolean; options: ChoiceCount[]; otherCount: number }
  | { kind: 'scale'; labels: string[]; counts: number[]; avg: number; sd: number; reverse: boolean }
  | { kind: 'nps'; score: number; detractors: number; passives: number; promoters: number; dist: number[] }
  | { kind: 'matrix'; labels: string[]; rows: { id: string; label: string; counts: number[]; avg: number }[] }
  | { kind: 'ranking'; items: { id: string; label: string; avgRank: number; firstPct: number }[] }
  /** Sayı: ilk aralık "≤ to", son aralık "≥ from" (açık uçlu) */
  | { kind: 'number'; unit: string; bins: { from: number; to: number; count: number }[]; avg: number; median: number; low: number; high: number }
  | { kind: 'date'; buckets: { month: string; count: number }[] }
  | { kind: 'text'; count: number };

export interface QuestionResult {
  id: string;
  /** soru kökü (sürümden bağımsız); "Aksiyon oluştur" bununla açılır (Faz 6) */
  lineage?: string;
  no: number;
  text: string;
  type: QuestionType;
  section: string;
  answered: number;
  skipped: number;
  conditional: boolean; // koşullu soru (herkese gösterilmedi)
  /** Cevaplayan eşik altındaysa sonuç gizli (az kişide dağılım kişiye işaret eder) */
  insufficient: boolean;
  /** fotoğraf sorusu: kabul edilen türler (belge de varsa raporda belge listesi gösterilir) */
  accept?: UploadKind[];
  data: QuestionData | null; // cevap yoksa veya yetersizse null
}

/** Rapordaki belge (PDF, Word, Excel, CSV) */
export interface ReportDocument {
  id: string;
  name: string;
  mime: string;
  size: number;
}

/** Belge adresleri: PDF tarayıcıda açılır (GET), indirme POST (izin + denetim kaydı) */
export function reportDocumentUrl(id: string, key: string, docId: string, mode: 'view' | 'download', wave?: string | null) {
  return `/api/reports/${encodeURIComponent(id)}/questions/${encodeURIComponent(key)}/documents/${encodeURIComponent(docId)}/${mode}${qs({ wave })}`;
}

/* ---------- Kırılımlar ---------- */

export type BreakdownDim = 'unit' | 'dealer' | 'personType';

export interface BreakdownQuery {
  dim: BreakdownDim;
  measure: string; // "overall" | "q:<soruId>" | "tag:<etiket>"
  parentId?: string; // birim ağacında inilen düğüm
}

export interface BreakdownRow {
  id: string;
  label: string;
  n: number | null; // gizliyse null
  value: number | null;
  hidden: 'insufficient' | 'complement' | null;
  hasChildren: boolean;
}

export interface BreakdownResult {
  dims: BreakdownDim[]; // bu ankette anlamlı kırılımlar
  measures: { id: string; label: string; kind: 'avg' | 'nps' }[];
  kind: 'avg' | 'nps';
  path: { id: string; label: string }[]; // birim ağacında konum
  rows: BreakdownRow[];
  total: { n: number | null; value: number | null }; // düğüm eşik altındaysa ikisi de null
}

/* ---------- Yorumlar ---------- */

export type CommentSort = 'random' | 'newest';

export interface CommentQuery {
  questionId?: string;
  q?: string;
  sort: CommentSort;
  page: number;
  /** 1: metinler maskesiz (ham) gelir. Yalnız "Ham yorum görme" yetkisiyle, dışa aktarma içindir; loglanır.
   *  Gerekçe ayrı parametre (reportsApi.comments → justification). */
  raw?: 1;
}

export interface CommentItem {
  id: string;
  text: string; // maskeli: "[İSİM] bey bu konuda…"
  field: string | null; // çoklu metinde alan adı
  masked: boolean;
}

export interface CommentResult {
  questions: { id: string; text: string; count: number }[];
  questionId: string | null;
  /** Seçili soru kısa metinse (tek kelime/ifade) liste etiket biçiminde gösterilir */
  compact: boolean;
  items: CommentItem[];
  total: number;
  pageSize: number;
  sorts: CommentSort[]; // anonimde yalnız "random"
}

/* ---------- Kişiler (yalnız isimli anket) ---------- */

export interface RespondentQuery {
  q?: string; // ad veya birimde arama
  page: number;
}

export interface RespondentItem {
  id: string; // cevabın kimliği
  name: string;
  unit: string;
  /** Rol kodu (people.roles.code): sistem rolleri employee/customer/stakeholder, kurum yenisini ekleyebilir */
  personType: string;
  wave: string; // hangi gönderimde cevapladı
  completedAt: string; // ISO
}

export interface RespondentResult {
  items: RespondentItem[];
  total: number;
  pageSize: number;
}

export interface RespondentAnswer {
  questionId: string;
  no: number;
  text: string;
  section: string;
  /** false: soru bu kişiye hiç gösterilmedi (koşullu soru) */
  shown: boolean;
  /** Okunur satırlar (çoklu seçimde her seçenek bir satır); boş geçildiyse null. Açık uçlu metin maskelidir. */
  answer: string[] | null;
}

export interface RespondentDetail extends RespondentItem {
  answers: RespondentAnswer[];
}

/** Kişi bazlı tablo (Excel sayfası için): her kişi bir satır, her soru bir sütun */
export interface RespondentTable {
  questions: { no: number; text: string }[];
  rows: (RespondentItem & { answers: (string | null)[] })[]; // sorularla aynı sırada; null = boş geçti / gösterilmedi
}

/** Bir cevabı veren kişiler ("A şıkkı → şu kişiler") */
export interface AnswerGroup {
  label: string; // cevabın okunur hali: seçenek adı, puan, "Satır: 4" ...
  people: { id: string; name: string; unit: string }[];
}

export interface QuestionRespondents {
  questionId: string;
  groups: AnswerGroup[]; // yalnız en az bir kişinin verdiği cevaplar
  skipped: AnswerGroup['people']; // soruyu görüp boş geçenler
}

/* ---------- Çıktı (Excel / PDF) ---------- */

export type ExportFormat = 'xlsx' | 'pdf';
/** 'respondents': kişi bazlı cevap sayfası; yalnız Excel'de, isimli ankette ve "Kişi bazlı döküm" yetkisiyle */
export type ExportPart = 'summary' | 'questions' | 'breakdowns' | 'comments' | 'respondents';

export interface ExportJob {
  id: string;
  status: 'running' | 'ready' | 'failed';
  format: ExportFormat;
  fileName: string;
  parts: ExportPart[];
  waveId: string | null;
  surveyId: string;
  /** true: yorumlar ve açık uçlu cevaplar dosyada maskesiz (yalnız "Ham yorum görme" yetkisiyle) */
  raw: boolean;
}

/* ---------- İstekler ---------- */

function qs(o: object): string {
  const p = new URLSearchParams();
  Object.entries(o).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '' && v !== 'all') p.set(k, String(v));
  });
  const s = p.toString();
  return s ? `?${s}` : '';
}

export const reportsApi = {
  photos: (id:string,key:string,wave?:string|null,archive=false,photoId?:string) =>
    apiFetch<string[]>(`/reports/${id}/questions/${encodeURIComponent(key)}/photos${archive?'/export':''}${qs({wave})}`, {method:archive?'POST':'GET',body:archive && photoId ? {photoId} : undefined}),
  documents: (id: string, key: string, wave?: string | null) =>
    apiFetch<ReportDocument[]>(`/reports/${id}/questions/${encodeURIComponent(key)}/documents${qs({ wave })}`),
  list: (q: ReportListQuery) => apiFetch<{ items: ReportListItem[] }>(`/reports${qs(q)}`),
  summary: (id: string, waveId?: string | null) => apiFetch<ReportSummary>(`/reports/${id}${qs({ wave: waveId })}`),
  questions: (id: string, waveId?: string | null) => apiFetch<{ items: QuestionResult[] }>(`/reports/${id}/questions${qs({ wave: waveId })}`),
  /** "Diğer" metinleri (maskeli) */
  otherTexts: (id: string, questionId: string, waveId?: string | null) =>
    apiFetch<{ items: string[] }>(`/reports/${id}/questions/${questionId}/other${qs({ wave: waveId })}`),
  breakdown: (id: string, q: BreakdownQuery, waveId?: string | null) => apiFetch<BreakdownResult>(`/reports/${id}/breakdown${qs({ ...q, wave: waveId })}`),
  /** Yorumlar; raw=1 (ham liste) gerekçe ister: `justification` (K6, sunucu ayrıca kod ister) */
  comments: (id: string, q: CommentQuery, waveId?: string | null, justification?: string) =>
    apiFetch<CommentResult>(`/reports/${id}/comments${qs({ ...q, wave: waveId, justification })}`),
  /** Ham yorum: "Ham yorum görme" izni + gerekçe + taze kod; her açılış gerekçesiyle loglanır */
  commentRaw: (id: string, commentId: string, justification: string) =>
    apiFetch<{ text: string }>(`/reports/${id}/comments/${commentId}/raw`, { method: 'POST', body: { justification } }),
  /** Cevaplayanlar (yalnız isimli anket + "Kişi bazlı döküm" izni + gerekçe + kod); açılış loglanır */
  respondents: (id: string, q: RespondentQuery, waveId: string | null | undefined, justification: string) =>
    apiFetch<RespondentResult>(`/reports/${id}/respondents${qs({ ...q, wave: waveId, justification })}`),
  /** Bir kişinin tüm cevapları; her açılış gerekçesiyle loglanır */
  respondent: (id: string, respondentId: string, justification: string) =>
    apiFetch<RespondentDetail>(`/reports/${id}/respondents/${respondentId}${qs({ justification })}`),
  /** Kişi bazlı tablonun tamamı (Excel çıktısı için); tek açılış olarak loglanır */
  respondentTable: (id: string, waveId: string | null | undefined, raw: boolean | undefined, justification: string) =>
    apiFetch<RespondentTable>(`/reports/${id}/respondent-table${qs({ wave: waveId, raw: raw ? 1 : undefined, justification })}`),
  /** Soru bazlı döküm (kapalı uçlu sorular; yalnız isimli anket + "Soru bazlı döküm" izni + gerekçe + kod) */
  questionRespondents: (id: string, questionId: string, waveId: string | null | undefined, justification: string) =>
    apiFetch<QuestionRespondents>(`/reports/${id}/questions/${questionId}/respondents${qs({ wave: waveId, justification })}`),
  /** Kişi sayfası ya da ham metin istenirse gerekçe zorunlu (sunucu ayrıca kod ister) */
  createExport: (
    id: string,
    body: { format: ExportFormat; parts: ExportPart[]; waveId: string | null; raw?: boolean; justification?: string },
  ) => apiFetch<ExportJob>(`/reports/${id}/exports`, { method: 'POST', body }),
  getExport: (jobId: string) => apiFetch<ExportJob>(`/reports/exports/${jobId}`),
};
