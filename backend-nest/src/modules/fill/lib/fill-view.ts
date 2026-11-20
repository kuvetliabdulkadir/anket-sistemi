// Doldurma ekranının saf hesapları (Faz 3 / 3.9a): link durumu ve anketin ekran görünümü.
// Sözleşme: frontend/packages/api/src/types.ts (FillStatus, FillResolveResponse, FillSurvey).
// Kişi bilgisi DÖNMEZ (ad, birim, telefon yok); yalnız devralma için telefonun son 4 hanesi.

export type FillStatus =
  | 'ok'
  | 'expired'
  | 'completed'
  | 'invalid'
  | 'not_started'
  | 'closed'
  | 'locked_elsewhere';

export interface DurumGirdisi {
  waveState: string; // draft / scheduled / sending / completed / stopped
  opensAt: Date | null;
  closesAt: Date | null;
  progress: string; // none / opened / started / completed / expired
}

/** Davetin durumu. Sıra önemli: doldurulmuş anket her durumda "zaten doldurdunuz" der. */
export function linkDurumu(
  d: DurumGirdisi,
  simdi: Date,
): { status: FillStatus; opensAt?: string; closedAt?: string } {
  if (d.progress === 'completed') return { status: 'completed' };
  if (d.waveState === 'draft') return { status: 'invalid' };
  if (d.waveState === 'stopped') return { status: 'closed' };
  if (d.waveState === 'scheduled' || (d.opensAt && d.opensAt > simdi)) {
    return { status: 'not_started', opensAt: d.opensAt?.toISOString() };
  }
  if (
    d.waveState === 'completed' ||
    d.progress === 'expired' ||
    (d.closesAt && d.closesAt <= simdi)
  ) {
    return { status: 'expired', closedAt: d.closesAt?.toISOString() };
  }
  return { status: 'ok' };
}

interface AnketBelgesi {
  subtitle?: string;
  welcomeText?: string;
  thankYouText?: string;
  settings?: Record<string, unknown>;
  sections?: unknown[];
}

/** Yayındaki belge + gönderim → doldurma ekranının anketi. Gizlilik ve eşik GÖNDERİMDEN gelir. */
export function anketGorunumu(
  baslik: string,
  belge: AnketBelgesi,
  dalga: {
    privacy: string;
    minGroup: number;
    closesAt: Date | null;
    /** otomatik gönderimde kuralın takibi açıksa sonda "İletişime geçelim mi?" (K17-a) */
    contactConsent?: boolean;
  },
) {
  const a = belge.settings ?? {};
  const bool = (k: string, v: boolean) =>
    typeof a[k] === 'boolean' ? (a[k] as boolean) : v;
  return {
    title: baslik,
    subtitle: belge.subtitle || undefined,
    description: belge.welcomeText || undefined,
    privacy:
      dalga.privacy === 'named' ? ('named' as const) : ('anonymous' as const),
    threshold: dalga.minGroup,
    deadline: dalga.closesAt?.toISOString() ?? '',
    estimatedMinutes:
      typeof a.estimatedMinutes === 'number' ? a.estimatedMinutes : 5,
    layout:
      a.layout === 'section' ? ('section' as const) : ('question' as const),
    showProgress: bool('showProgress', true),
    showNumbers: bool('showNumbers', true),
    autoAdvance: bool('autoAdvance', true),
    showReview: bool('showReview', false),
    thankYouText: belge.thankYouText || undefined,
    ...(dalga.contactConsent ? { contactConsent: true } : {}),
    sections: belge.sections ?? [],
  };
}
