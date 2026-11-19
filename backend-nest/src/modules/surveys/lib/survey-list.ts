// Anketlerim listesinin saf kuralları (Faz 2 / 2.7): sekme süzgeci, sekme sayıları, sıralama.
// Veritabanı yok. Sözleşme: frontend/packages/api/src/surveyList.ts; davranış sahte API ile aynı
// (mock/handlers/surveyList.ts).
import type { SurveyStatus } from './survey-doc.js';

export type SurveyTab = SurveyStatus | 'all';
export type SurveySort = 'updated' | 'created' | 'deadline' | 'title';

/** Liste satırı (sözleşmedeki SurveySummary). */
export interface SurveySummary {
  id: string;
  title: string;
  categoryId: string | null;
  status: SurveyStatus;
  version: number;
  questionCount: number;
  privacy: 'anonymous' | 'named';
  /** Gönderim Faz 3'te; o zamana kadar katılım yok. */
  participation: { invited: number; completed: number } | null;
  locked: boolean;
  deadline: string | null;
  scheduledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export const SEKMELER: readonly SurveyTab[] = [
  'all',
  'draft',
  'scheduled',
  'active',
  'finished',
  'archived',
];

/**
 * Sekme sayıları: durum dışındaki süzgeçler uygulanmış satırlardan. "all" arşivi saymaz
 * (sahte API ile aynı).
 */
export function sekmeSayilari(
  satirlar: readonly SurveySummary[],
): Record<SurveyTab, number> {
  const n = Object.fromEntries(SEKMELER.map((t) => [t, 0])) as Record<
    SurveyTab,
    number
  >;
  for (const s of satirlar) {
    n[s.status] += 1;
    if (s.status !== 'archived') n.all += 1;
  }
  return n;
}

/** Sekmeye düşen satırlar, istenen sırayla. */
export function sekmeSatirlari(
  satirlar: readonly SurveySummary[],
  sekme: SurveyTab,
  sira: SurveySort,
): SurveySummary[] {
  return satirlar
    .filter((s) =>
      sekme === 'all' ? s.status !== 'archived' : s.status === sekme,
    )
    .sort(siralayici(sira));
}

/** Son günü boş olanlar sona; başlık Türkçe alfabeyle. */
function siralayici(sira: SurveySort) {
  return (a: SurveySummary, b: SurveySummary): number => {
    if (sira === 'title') return a.title.localeCompare(b.title, 'tr');
    if (sira === 'created') return b.createdAt.localeCompare(a.createdAt);
    if (sira === 'deadline')
      return (a.deadline ?? '9999').localeCompare(b.deadline ?? '9999');
    return b.updatedAt.localeCompare(a.updatedAt);
  };
}

/** Dönem süzgeci (oluşturma tarihine göre) gün karşılığı. */
export const DONEM_GUN = { '30d': 30, '90d': 90, year: 365 } as const;
export type SurveyPeriod = 'all' | keyof typeof DONEM_GUN;
