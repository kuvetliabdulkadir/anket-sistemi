// Olay yüklemesinde bulunamayan bayi adı için benzer bayi önerisi. Saf, testli.
// "Kadikoy Magaza" → "Kadıköy Mağazası" gibi yazım farklarını yakalar; öneri yalnız öneridir, kullanıcı onaylar.
import { fold } from '../../../common/text/text.js';

/** Bayi adlarında ayırt etmeyen genel sözcükler (fold edilmiş hâlleriyle) */
const GENEL = new Set([
  'magazasi',
  'magaza',
  'mgz',
  'bayii',
  'bayi',
  'bayisi',
  'subesi',
  'sube',
  'ltd',
  'sti',
  'as',
]);

/** Karşılaştırma çekirdeği: Türkçe harf/büyüklük duyarsız, noktalama ve genel sözcükler atılır. */
export function bayiCekirdek(ad: string): string {
  return fold(ad)
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((w) => w && !GENEL.has(w))
    .join('');
}

/** İki metin arası düzenleme uzaklığı (Levenshtein). */
function uzaklik(a: string, b: string): number {
  let once = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const simdi = [i];
    for (let j = 1; j <= b.length; j++)
      simdi[j] = Math.min(
        once[j] + 1,
        simdi[j - 1] + 1,
        once[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    once = simdi;
  }
  return once[b.length];
}

/** En çok benzeyen bayi; yeterince benzeyen yoksa null. */
export function bayiOnerisi<
  T extends { id: string; name: string; code: string | null },
>(yazi: string, bayiler: T[]): T | null {
  const c = bayiCekirdek(yazi);
  if (c.length < 3) return null;
  let en: { b: T; puan: number } | null = null;
  for (const b of bayiler) {
    const d = bayiCekirdek(b.name);
    if (!d) continue;
    let puan = 1 - uzaklik(c, d) / Math.max(c.length, d.length);
    // Biri diğerini içeriyorsa ("kadikoy" ⊂ "kadikoymerkez") güçlü aday
    if (c.length >= 4 && d.length >= 4 && (c.includes(d) || d.includes(c)))
      puan = Math.max(puan, 0.85);
    if (!en || puan > en.puan) en = { b, puan };
  }
  return en && en.puan >= 0.75 ? en.b : null;
}
