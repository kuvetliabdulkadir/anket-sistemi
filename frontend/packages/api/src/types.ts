// API'nin veri tipleri (sözleşme). Backend hazır olunca aynı şekilde döndürmeli.
// Tasarım belgesi bölüm 10 ve 11.3.

/* ---------- Soru tipleri ---------- */

/** 17 soru tipi (K5). Yeni tip eklenince buraya ve survey-renderer kaydına eklenir. */
/** Fotoğraf sorusunda kabul edilen tür: fotoğraf ya da belge (PDF, Word, Excel, CSV) */
export type UploadKind = 'photo' | 'document';

export type QuestionType =
  | 'single' // tek seçim
  | 'multi' // çoklu seçim
  | 'dropdown' // açılır liste
  | 'yes_no' // evet / hayır
  | 'scale5' // 1–5 ölçek
  | 'star' // yıldız
  | 'nps' // 0–10
  | 'semantic_diff' // anlamsal fark (iki zıt kelime)
  | 'matrix' // matris
  | 'ranking' // sıralama
  | 'short_text'
  | 'long_text'
  | 'photo'
  | 'multi_text' // çoklu metin kutusu
  | 'repeat_list' // liste / çoklu giriş (katılımcı madde ekler)
  | 'number'
  | 'date';

export interface Option {
  id: string;
  label: string;
}

/** Koşullu gösterim kuralı: "3. soruya 1 veya 2 denirse göster" */
export interface LogicRule {
  questionId: string;
  op: 'in' | 'not_in' | 'gt' | 'lt' | 'answered';
  values?: (string | number)[];
}
export interface Logic {
  match: 'all' | 'any'; // VE / VEYA
  rules: LogicRule[];
}

export interface Question {
  id: string;
  type: QuestionType;
  text: string;
  description?: string;
  required: boolean;
  options?: Option[]; // seçimli tipler, sıralama
  allowOther?: boolean; // "Diğer (belirtiniz)"
  minSelect?: number;
  maxSelect?: number;
  scaleLabels?: { left: string; right: string }; // ölçek uç etiketleri
  valueLabels?: string[]; // ölçek/yıldız her değerin etiketi
  points?: 5 | 7; // anlamsal fark nokta sayısı
  rows?: Option[]; // matris satırları
  fields?: { id: string; label: string; required: boolean }[]; // çoklu metin
  minItems?: number; // liste: en az madde sayısı (varsayılan 1)
  maxItems?: number; // liste: en fazla madde sayısı (varsayılan 5); fotoğraf sorusu: en çok fotoğraf (varsayılan 3)
  maxDocs?: number; // fotoğraf sorusu: en çok belge (varsayılan 3)
  accept?: UploadKind[]; // fotoğraf sorusu: kabul edilen türler (yoksa yalnız fotoğraf)
  min?: number;
  max?: number;
  decimals?: boolean;
  unit?: string; // sayı birimi ("yıl")
  maxLength?: number;
  minDate?: string;
  maxDate?: string;
  /** Hareketli sınır: past = bugünden sonrası seçilemez (doğum tarihi), future = bugünden öncesi seçilemez (randevu) */
  dateLimit?: 'past' | 'future';
  shuffle?: boolean; // seçenekleri / matris satırlarını karıştır
  reverse?: boolean; // ters puanlama (raporda olumsuz ifade için)
  format?: 'free' | 'email' | 'phone'; // kısa metin biçimi
  rankTop?: number; // sıralamada yalnız ilk N sıralanır
  reportTag?: string; // rapor etiketi (boyut/tema; raporda gruplama)
  logic?: Logic;
}

export interface Section {
  id: string;
  title: string;
  questions: Question[];
}

/* ---------- Cevaplar ---------- */

/** Bir sorunun cevabı. Tipine göre biçim değişir. */
export type AnswerValue =
  | string // tek seçim, metin, tarih
  | string[] // çoklu seçim, sıralama, liste / çoklu giriş
  | number // ölçek, yıldız, nps, sayı
  | Record<string, string | number> // matris (satır→değer), çoklu metin (alan→metin)
  | null;

export type Answers = Record<string, AnswerValue>;

/** Seçili "Diğer" seçeneğinin metni ayrı tutulur */
export type OtherTexts = Record<string, string>;

/* ---------- Doldurma ---------- */

export type PrivacyMode = 'anonymous' | 'named';

/** Doldurma ekranına gelen anket bilgisi (kişi bilgisi içermez) */
export interface FillSurvey {
  title: string;
  subtitle?: string;
  description?: string;
  privacy: PrivacyMode;
  threshold: number; // sonuç eşiği
  deadline: string; // ISO tarih (UTC)
  estimatedMinutes: number;
  layout: 'question' | 'section'; // her soru ayrı ekran / her bölüm ayrı ekran
  showProgress: boolean;
  showNumbers: boolean;
  autoAdvance: boolean; // otomatik geçiş
  showReview: boolean; // göndermeden önce özet
  thankYouText?: string;
  contactConsent?: boolean; // müşteri anketinde "iletişime geçelim mi?" sorusu (K17-a)
  sections: Section[];
}

/** Link durumları (tasarım F-05) */
export type FillStatus =
  | 'ok'
  | 'expired'
  | 'completed'
  | 'invalid'
  | 'not_started'
  | 'closed'
  | 'locked_elsewhere';

export interface FillResolveResponse {
  status: FillStatus;
  survey?: FillSurvey;
  draft?: { answers: Answers; other: OtherTexts; position: number };
  opensAt?: string; // henüz başlamadıysa
  closedAt?: string; // süresi dolduysa
  phoneLast4?: string; // devralma kodunun gideceği numaranın son 4 hanesi
  logoPosition?: 'left' | 'center' | 'hidden'; // Ayarlar → Doldurma ekranı; yoksa sol
  supportContact?: string; // Ayarlar → Genel → Destek iletişimi; yoksa varsayılan metin
}

/* ---------- Hata ---------- */

/** Backend mesaj değil kod gönderir; arayüz kodu Türkçe metne çevirir */
export interface ApiErrorBody {
  code: string;
  fields?: Record<string, string>;
}
