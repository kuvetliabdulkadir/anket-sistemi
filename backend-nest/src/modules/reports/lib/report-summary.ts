// Rapor özetinin hesapları (Faz 4 / 4.3b). Saf, testli. Sahte API'deki hesapla aynı kurallar
// (frontend/packages/api/src/mock/handlers/reportSummary.ts, reportCalc.ts):
//   - ölçek cevapları 1–5'e çevrilir, ters puanlı soru çevrilir (yüksek = olumlu)
//   - olumlu = 4–5 puan oranı; NPS = ilk NPS sorusu (9–10 öneren, 0–6 kötüleyen)
//   - günlük katılım: anonimde ardışık günler eşiğe ulaşana kadar birleştirilir
//   - boyutlar: rapor etiketleri; etiket yoksa bölümler

export const OLCEK_TIPLERI = ['scale5', 'star', 'semantic_diff', 'matrix'];

export interface SoruBilgisi {
  id: string;
  /** sürümler arası aynı soru */
  lineage: string;
  type: string;
  reverse: boolean;
  /** anlamsal farkta nokta sayısı (5 ya da 7) */
  points: number | null;
  dimension: string | null;
  section: string | null;
  /** sıralama: bölüm sırası * 1000 + soru sırası */
  sort: number;
}

export interface PuanSatiri {
  questionId: string;
  value: number;
}

const r1 = (v: number) => Math.round(v * 10) / 10;
const yuzde = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

/** Ölçek cevabının 1–5 karşılığı; ölçek değilse null. */
export function olcekPuani(
  q: Pick<SoruBilgisi, 'type' | 'points' | 'reverse'>,
  v: number,
): number | null {
  if (!OLCEK_TIPLERI.includes(q.type)) return null;
  const nokta = q.type === 'semantic_diff' ? (q.points ?? 5) : 5;
  const s = 1 + ((v - 1) * 4) / (nokta - 1);
  return q.reverse ? 6 - s : s;
}

export function npsOf(degerler: number[]) {
  const n = degerler.length;
  const p = degerler.filter((v) => v >= 9).length;
  const d = degerler.filter((v) => v <= 6).length;
  return {
    score: yuzde(p, n) - yuzde(d, n),
    promoters: yuzde(p, n),
    detractors: yuzde(d, n),
    passives: n ? 100 - yuzde(p, n) - yuzde(d, n) : 0,
  };
}

/** Soruları sıraya dizer; aynı soru birden çok sürümde varsa ilk geçen sırası esas. */
const sirali = (sorular: Iterable<SoruBilgisi>) =>
  [...sorular].sort((a, b) => a.sort - b.sort);

function puanlar(
  sorular: Map<string, SoruBilgisi>,
  satirlar: PuanSatiri[],
  suz: (q: SoruBilgisi) => boolean,
) {
  const out: number[] = [];
  for (const s of satirlar) {
    const q = sorular.get(s.questionId);
    if (!q || !suz(q)) continue;
    const p = olcekPuani(q, s.value);
    if (p !== null) out.push(p);
  }
  return out;
}

export interface KpiSeti {
  average: number | null;
  nps: number | null;
  positive: number | null;
}

export function kpiSeti(
  sorular: Map<string, SoruBilgisi>,
  satirlar: PuanSatiri[],
): KpiSeti {
  const xs = puanlar(sorular, satirlar, () => true);
  const ilkNps = sirali(sorular.values()).find((q) => q.type === 'nps');
  const npsDegerleri = ilkNps
    ? satirlar
        .filter((s) => sorular.get(s.questionId)?.lineage === ilkNps.lineage)
        .map((s) => s.value)
    : [];
  return {
    average: xs.length ? r1(xs.reduce((a, b) => a + b, 0) / xs.length) : null,
    nps: ilkNps && npsDegerleri.length ? npsOf(npsDegerleri).score : null,
    positive: xs.length
      ? yuzde(xs.filter((x) => x >= 3.99).length, xs.length)
      : null,
  };
}

export interface GunDilimi {
  from: string;
  to: string;
  count: number;
}

const GUN = 86_400_000;
const iso = (gun: string) => `${gun}T00:00:00.000Z`;

/**
 * Günlük katılım (gün = YYYY-MM-DD). Arada cevapsız günler 0 ile doldurulur. Anonimde ardışık
 * günler eşiğe ulaşana kadar birleşir; eşiğe ulaşmayan son parça bir öncekine katılır.
 */
export function gunluk(
  gunler: { gun: string; n: number }[],
  anonim: boolean,
  esik: number,
): GunDilimi[] {
  if (!gunler.length) return [];
  const say = new Map(gunler.map((g) => [g.gun, g.n]));
  const sirada = [...say.keys()].sort();
  const ilk = Date.parse(iso(sirada[0]!));
  const son = Date.parse(iso(sirada[sirada.length - 1]!));
  const hepsi: GunDilimi[] = [];
  for (let t = ilk; t <= son; t += GUN) {
    const d = new Date(t).toISOString();
    hepsi.push({ from: d, to: d, count: say.get(d.slice(0, 10)) ?? 0 });
  }
  if (!anonim) return hepsi;

  const out: GunDilimi[] = [];
  let acik = false;
  let cur = hepsi[0]!;
  for (const d of hepsi) {
    cur = acik
      ? { from: cur.from, to: d.to, count: cur.count + d.count }
      : { ...d };
    acik = cur.count < esik;
    if (!acik) out.push(cur);
  }
  const kuyruk = out[out.length - 1];
  if (acik && kuyruk)
    out[out.length - 1] = {
      from: kuyruk.from,
      to: cur.to,
      count: kuyruk.count + cur.count,
    };
  else if (acik) out.push(cur);
  return out;
}

export interface Boyutlar {
  dimensions: { label: string; avg: number; questions: number }[];
  dimensionSource: 'tag' | 'section';
}

/** Rapor etiketlerine (yoksa bölümlere) göre ortalama puan. Soru sayısı = farklı soru (lineage). */
export function boyutlar(
  sorular: Map<string, SoruBilgisi>,
  satirlar: PuanSatiri[],
): Boyutlar {
  const olcek = sirali(sorular.values()).filter((q) =>
    OLCEK_TIPLERI.includes(q.type),
  );
  const etiketli = olcek.some((q) => q.dimension);
  const anahtar = (q: SoruBilgisi) => (etiketli ? q.dimension : q.section);
  const gruplar: string[] = [];
  for (const q of olcek) {
    const k = anahtar(q);
    if (k && !gruplar.includes(k)) gruplar.push(k);
  }
  return {
    dimensionSource: etiketli ? 'tag' : 'section',
    dimensions: gruplar
      .map((label) => {
        const xs = puanlar(sorular, satirlar, (q) => anahtar(q) === label);
        const soru = new Set(
          olcek.filter((q) => anahtar(q) === label).map((q) => q.lineage),
        ).size;
        return {
          label,
          avg: xs.length ? r1(xs.reduce((a, b) => a + b, 0) / xs.length) : 0,
          questions: soru,
        };
      })
      .filter((g) => g.avg > 0),
  };
}
