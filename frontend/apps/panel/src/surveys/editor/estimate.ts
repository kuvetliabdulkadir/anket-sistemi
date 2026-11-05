// Tahmini cevaplama süresi: her soru tipinin ortalama süresi (survey-renderer kaydı) toplanır.
// Doldurma giriş ekranındaki "~5 dk" buradan gelir; Ayarlar'da elle değiştirilebilir.
import type { Section } from '@anket/api';
import { getTypeDef } from '@anket/survey-renderer';

export function estimateMinutes(sections: Section[]): number {
  const seconds = sections.flatMap((s) => s.questions).reduce((sum, q) => sum + (getTypeDef(q.type)?.seconds ?? 10), 0);
  return Math.max(1, Math.ceil(seconds / 60));
}
