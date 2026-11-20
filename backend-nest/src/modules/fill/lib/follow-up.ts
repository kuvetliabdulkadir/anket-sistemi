// Takip listesi kararı (Faz 4 / 4.11, K17-a). Saf, testli.
// Doldurma ekranı, kuralda takip açıksa anketin sonuna "İletişime geçelim mi?" sorusunu
// `__consent` kimliğiyle ekler (frontend/apps/fill/src/flow/pages.ts, CONSENT_ID).
// Yalnız "yes" takip satırı açar; "no" ya da boş cevap hiç saklanmaz.
// Düşük puan: NPS cevabı npsMax'a, ölçek/yıldız cevabı scaleMax'a eşit ya da altındaysa.
import type { SoruEslemesi } from './answer-rows.js';

export const ONAY_KIMLIGI = '__consent';

export interface TakipAyari {
  enabled: boolean;
  npsMax: number;
  scaleMax: number;
}

/** Kural ayarını güvenle okur (jsonb); biçimi bozuksa takip kapalı sayılır. */
export function takipAyari(v: unknown): TakipAyari | null {
  if (!v || typeof v !== 'object') return null;
  const x = v as Record<string, unknown>;
  if (x.enabled !== true) return null;
  const sayi = (n: unknown, varsayilan: number) =>
    typeof n === 'number' && Number.isFinite(n) ? n : varsayilan;
  return {
    enabled: true,
    npsMax: sayi(x.npsMax, 6),
    scaleMax: sayi(x.scaleMax, 2),
  };
}

/** Takip satırı açılacaksa düşük puan bayrağı, açılmayacaksa null. */
export function takipKarari(
  ayar: TakipAyari | null,
  answers: Record<string, unknown>,
  sorular: ReadonlyMap<string, Pick<SoruEslemesi, 'type'>>,
): { low: boolean } | null {
  if (!ayar || answers[ONAY_KIMLIGI] !== 'yes') return null;
  let low = false;
  for (const [kimlik, deger] of Object.entries(answers)) {
    const q = sorular.get(kimlik);
    if (!q || typeof deger !== 'number') continue;
    if (q.type === 'nps' && deger <= ayar.npsMax) low = true;
    if ((q.type === 'scale5' || q.type === 'star') && deger <= ayar.scaleMax)
      low = true;
  }
  return { low };
}
