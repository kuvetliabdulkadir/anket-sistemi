// Olay alanlarının saf kısmı: kod üretimi, tür ve değer doğrulaması. Birim testli.
import { randomUUID } from 'node:crypto';

export const ALAN_SINIRI = 30;
export const ALAN_ADI_EN_FAZLA = 60;
export const SECENEK_SINIRI = 30;
export const DEGER_EN_FAZLA = 200;
export const ALAN_TURLERI = ['text', 'number', 'date', 'choice'] as const;
export type AlanTuru = (typeof ALAN_TURLERI)[number];

/** Sabit ASCII kod: 'f_' + rastgele 10 hane. Olaylarda bu saklanır, ad değişse de kalır. */
export const yeniAlanKodu = (): string =>
  `f_${randomUUID().replace(/-/g, '').slice(0, 10)}`;

/**
 * Ham değeri alanın türüne göre denetler. Dönüş: temiz değer (boşsa null) ya da undefined (geçersiz).
 * number → sayı; date → YYYY-MM-DD; choice → seçeneklerden biri (büyük/küçük harf duyarsız).
 */
export function alanDegeri(
  tur: AlanTuru,
  secenekler: readonly string[],
  ham: unknown,
): string | number | null | undefined {
  const s = (typeof ham === 'number' ? String(ham) : String(ham ?? '')).trim();
  if (!s) return null;
  if (s.length > DEGER_EN_FAZLA) return undefined;
  if (tur === 'text') return s;
  if (tur === 'number') {
    const n = Number(s.replace(',', '.'));
    return Number.isFinite(n) ? n : undefined;
  }
  if (tur === 'date') return tarihiCoz(s) ?? undefined;
  const k = s.toLocaleLowerCase('tr');
  return secenekler.find((x) => x.toLocaleLowerCase('tr') === k);
}

/**
 * Tarih: YYYY-AA-GG, GG.AA.YYYY, GG/AA/YYYY ya da Excel gün sayısı (1900 sistemi) → YYYY-AA-GG; geçersizse null.
 */
export function tarihiCoz(s: string): string | null {
  let y: number, a: number, g: number;
  let m: RegExpExecArray | null;
  if ((m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s))) [y, a, g] = [+m[1]!, +m[2]!, +m[3]!];
  else if ((m = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(s))) [g, a, y] = [+m[1]!, +m[2]!, +m[3]!];
  else if (/^\d{5}$/.test(s) && +s >= 20000 && +s <= 80000) {
    // Excel seri günü: 25569 = 1970-01-01
    const d = new Date((+s - 25569) * 86400000);
    [y, a, g] = [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()];
  } else return null;
  const d = new Date(Date.UTC(y, a - 1, g));
  if (d.getUTCFullYear() !== y || d.getUTCMonth() !== a - 1 || d.getUTCDate() !== g) return null;
  return `${String(y).padStart(4, '0')}-${String(a).padStart(2, '0')}-${String(g).padStart(2, '0')}`;
}
