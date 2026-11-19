// Anket belgesinin biçimi ve varsayılanları (K1: taslak tek belge, versions.draft_doc).
// Saf dosya: veritabanı yok. Sözleşme: frontend/packages/api/src/surveys.ts (SurveyDraft).
//
// Belgede yalnız İÇERİK var (alt başlık, karşılama/teşekkür metni, ayarlar, bölümler).
// Başlık ve kategori surveys tablosunda: listede ve aramada belgeyi açmadan gerekiyorlar.

/** Belgenin içeriği; versions.draft_doc ve yayında versions.definition bu biçimde. */
export interface SurveyDoc {
  subtitle: string;
  welcomeText: string;
  thankYouText: string;
  settings: Record<string, unknown>;
  sections: unknown[];
}

/** Yeni anketin varsayılan ayarları. Sahte API'deki DEFAULT_SETTINGS ile aynı. */
export const VARSAYILAN_AYARLAR = {
  privacy: 'anonymous',
  threshold: 5,
  refreshEvery: 5,
  layout: 'question',
  showProgress: true,
  showNumbers: true,
  autoAdvance: true,
  showReview: false,
  defaultDays: 14,
  estimatedMinutes: null,
  singleDevice: true,
  takeover: 'sms',
} as const;

export const VARSAYILAN_KARSILAMA =
  'Görüşleriniz bizim için önemli. Anket birkaç dakika sürer.';
export const VARSAYILAN_TESEKKUR = 'Katılımınız için teşekkür ederiz.';

/** Açık sürümün belgesi: taslaksa çalışma kopyası, yayındaysa değişmez anlık görüntü. */
export function belgeOf(r: {
  version_state: string;
  draft_doc: SurveyDoc | null;
  definition: SurveyDoc | null;
}): SurveyDoc {
  return (
    (r.version_state === 'draft' ? r.draft_doc : r.definition) ?? bosBelge()
  );
}

export function bosBelge(): SurveyDoc {
  return {
    subtitle: '',
    welcomeText: VARSAYILAN_KARSILAMA,
    thankYouText: VARSAYILAN_TESEKKUR,
    settings: { ...VARSAYILAN_AYARLAR },
    sections: [],
  };
}

/** Veritabanındaki anket durumu → sözleşmedeki ad (K2: arayüz değişmez, sunucu çevirir). */
export type SurveyStatus =
  'draft' | 'scheduled' | 'active' | 'finished' | 'archived';
const DURUM: Record<string, SurveyStatus> = {
  draft: 'draft',
  scheduled: 'scheduled',
  live: 'active',
  closed: 'finished',
  archived: 'archived',
};
export const durumAdi = (db: string): SurveyStatus => DURUM[db] ?? 'draft';

/**
 * Etag: sürüm numarası + taslak sayacı ("1.4"). Yalnız sayaç olsaydı yeni sürümde sayaç
 * baştan başladığında eski penceredeki "3" yeni taslağın "3"üyle eşleşebilirdi.
 */
export const etagOf = (no: number, rev: number): string => `${no}.${rev}`;

/** "1.4" → { no: 1, rev: 4 }; bozuksa null. */
export function etagCoz(etag: string): { no: number; rev: number } | null {
  const m = /^(\d{1,6})\.(\d{1,9})$/.exec(etag);
  return m ? { no: Number(m[1]), rev: Number(m[2]) } : null;
}

/** Soru sayısı (bölümlerdeki questions dizilerinin toplamı). */
export function soruSayisi(doc: Pick<SurveyDoc, 'sections'>): number {
  let n = 0;
  for (const s of doc.sections) {
    const q = (s as { questions?: unknown }).questions;
    if (Array.isArray(q)) n += q.length;
  }
  return n;
}
