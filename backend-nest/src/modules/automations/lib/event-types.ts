// Kuruma özel olay türlerinin saf kısmı: ad eşleştirme anahtarı, hazır türle eşleme, kod üretimi.
// Eşleştirme fold() ile yapılır (büyük/küçük harf, boşluk, Türkçe İ/ı duyarsız). Birim testli.
import { randomUUID } from 'node:crypto';
import { fold } from '../../../common/text/text.js';
import { OLAYLAR } from './rule-rules.js';

export const OZEL_TUR_SINIRI = 50;
export const TUR_ADI_EN_FAZLA = 60;

/** Ad → eşleştirme anahtarı (saklanan name_key). */
export const turAnahtari = (ad: string): string => fold(ad);

/** Ad hazır türlerden birinin etiketiyle (ya da kodla) eşleşiyorsa o türün kodu. */
export function hazirTurKodu(ad: string): string | null {
  const a = turAnahtari(ad);
  if (!a) return null;
  return (
    OLAYLAR.find((o) => turAnahtari(o.label) === a || o.type === a)?.type ??
    null
  );
}

/** Sabit ASCII kod: 'c_' + rastgele 10 hane. Kural ve olaylarda bu saklanır, ad değişse de kalır. */
export const yeniTurKodu = (): string =>
  `c_${randomUUID().replace(/-/g, '').slice(0, 10)}`;
