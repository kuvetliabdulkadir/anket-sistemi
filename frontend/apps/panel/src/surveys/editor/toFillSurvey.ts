// Editördeki taslağı doldurma ekranının beklediği biçime çevirir (önizleme için).
// Son gün, varsayılan cevaplama süresinden (gün) türetilir; gerçek tarih gönderimde belirlenir.
import type { DraftContent, FillSurvey } from '@anket/api';
import { estimateMinutes } from './estimate';

export function toFillSurvey(c: DraftContent): FillSurvey {
  const st = c.settings;
  return {
    title: c.title,
    subtitle: c.subtitle || undefined,
    description: c.welcomeText || undefined,
    privacy: st.privacy,
    threshold: st.threshold,
    deadline: new Date(Date.now() + st.defaultDays * 86_400_000).toISOString(),
    estimatedMinutes: st.estimatedMinutes ?? estimateMinutes(c.sections),
    layout: st.layout,
    showProgress: st.showProgress,
    showNumbers: st.showNumbers,
    autoAdvance: st.autoAdvance,
    showReview: st.showReview,
    thankYouText: c.thankYouText || undefined,
    sections: c.sections,
  };
}
