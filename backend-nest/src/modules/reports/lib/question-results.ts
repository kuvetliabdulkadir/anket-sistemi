// Soru bazında toplu sonuçlar (Faz 4 / 4.4). Saf, testli. Sahte API ile aynı kurallar
// (frontend/packages/api/src/mock/handlers/reportCalc.ts):
//   - yalnız toplam sayılar çıkar; kişi bazında cevap dönmez
//   - cevaplayanı eşik altında kalan sorunun sonucu verilmez (insufficient)
//   - sayı sorusunda iki uçtan eşik kadar değer ayrı görünmez (ilk/son aralık açık uçlu)
// Sapma: "atlanan" koşullu soruda 0 — veritabanı gösterilip boş bırakılanı tutmaz.
import type { SoruMeta } from './question-meta.js';

/** Görünür bir cevabın bir soruya ait tek satırı (resp.answers). */
export interface CevapParcasi {
  lineage: string;
  responseId: string;
  option: string | null; // seçenek değeri (editör kimliği)
  row: string | null; // matris satırı anahtarı
  num: number | null;
  date: string | null; // YYYY-MM-DD
}

const DIGER = '__other';
const r1 = (v: number) => Math.round(v * 10) / 10;
const yuzde = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);
const ort = (xs: number[]) =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
const ss = (xs: number[]) => {
  const m = ort(xs);
  return Math.sqrt(ort(xs.map((x) => (x - m) ** 2)));
};
const say = (xs: number[], v: number) => xs.filter((x) => x === v).length;

/** Cevap başına satırlar → kişi başına tek değer gereken tiplerde ilk satır. */
const kisiBasi = (ps: CevapParcasi[]) => {
  const m = new Map<string, CevapParcasi[]>();
  for (const p of ps) m.set(p.responseId, [...(m.get(p.responseId) ?? []), p]);
  return [...m.values()];
};

function secim(q: SoruMeta, kisiler: CevapParcasi[][]) {
  const sayi = (v: string) =>
    kisiler.filter((k) => k.some((p) => p.option === v)).length;
  const diger = sayi(DIGER);
  const secenekler = q.options.filter((o) => !o.isOther || diger > 0);
  return {
    kind: 'choice' as const,
    multi: q.type === 'multi',
    options: secenekler.map((o) => {
      const n = sayi(o.value);
      return {
        id: o.isOther ? 'other' : o.value,
        label: o.label,
        count: n,
        pct: yuzde(n, kisiler.length),
      };
    }),
    otherCount: diger,
  };
}

/** Sayı sorusu: uçlardan k değer kırpılır, kalan aralık en çok 6 dilime bölünür. */
export function sayiDagilimi(degerler: number[], esik: number, unit: string) {
  const s = [...degerler].sort((a, b) => a - b);
  const k = Math.min(esik, Math.floor((s.length - 1) / 2));
  const lo = s[k]!;
  const hi = s[s.length - 1 - k]!;
  const gen = Math.max(1, Math.ceil((hi - lo + 1) / 6));
  const adet = Math.ceil((hi - lo + 1) / gen);
  const r2 = (value: number) => Math.round(value * 100) / 100;
  const step = s.some((x) => !Number.isInteger(x)) ? 0.01 : 1;
  const bins = Array.from({ length: adet }, (_, i) => {
    const from = r2(lo + i * gen);
    const to = r2(from + gen - step);
    const count = s.filter(
      (x) => (i === 0 || x >= from) && (i === adet - 1 || x <= to),
    ).length;
    return { from, to, count };
  });
  return {
    kind: 'number' as const,
    unit,
    bins,
    avg: r1(ort(s)),
    median: s[Math.floor(s.length / 2)]!,
    low: lo,
    high: hi,
  };
}

function veri(q: SoruMeta, ps: CevapParcasi[], esik: number) {
  const kisiler = kisiBasi(ps);
  const nums = kisiler
    .map((k) => k[0]!.num)
    .filter((x): x is number => x !== null);
  switch (q.type) {
    case 'single':
    case 'dropdown':
    case 'yes_no':
    case 'multi':
      return secim(q, kisiler);
    case 'scale5':
    case 'star':
    case 'semantic_diff':
      return {
        kind: 'scale' as const,
        labels: q.labels,
        counts: Array.from({ length: q.points }, (_, i) => say(nums, i + 1)),
        avg: r1(ort(nums)),
        sd: r1(ss(nums)),
        reverse: q.reverse,
      };
    case 'nps': {
      const p = nums.filter((v) => v >= 9).length;
      const d = nums.filter((v) => v <= 6).length;
      const n = nums.length;
      return {
        kind: 'nps' as const,
        score: yuzde(p, n) - yuzde(d, n),
        promoters: yuzde(p, n),
        detractors: yuzde(d, n),
        passives: n ? 100 - yuzde(p, n) - yuzde(d, n) : 0,
        dist: Array.from({ length: 11 }, (_, i) => say(nums, i)),
      };
    }
    case 'matrix':
      return {
        kind: 'matrix' as const,
        labels: q.labels,
        rows: q.rows.map((r) => {
          const xs = ps
            .filter((p) => p.row === r.key && p.num !== null && p.num > 0)
            .map((p) => p.num!);
          return {
            id: r.key,
            label: r.label,
            counts: [1, 2, 3, 4, 5].map((v) => say(xs, v)),
            avg: r1(ort(xs)),
          };
        }),
      };
    case 'ranking': {
      const items = q.options
        .filter((o) => !o.isOther)
        .map((o) => {
          const sira = ps
            .filter((p) => p.option === o.value && p.num !== null)
            .map((p) => p.num!);
          return {
            id: o.value,
            label: o.label,
            avgRank: r1(ort(sira)),
            firstPct: yuzde(say(sira, 1), kisiler.length),
          };
        });
      return {
        kind: 'ranking' as const,
        items: items.sort((a, b) => a.avgRank - b.avgRank),
      };
    }
    case 'number':
      return sayiDagilimi(nums, esik, q.unit);
    case 'date': {
      const aylar = new Map<string, number>();
      for (const k of kisiler) {
        const d = k[0]!.date;
        if (d) aylar.set(d.slice(0, 7), (aylar.get(d.slice(0, 7)) ?? 0) + 1);
      }
      return {
        kind: 'date' as const,
        buckets: [...aylar.entries()]
          .sort()
          .map(([m, count]) => ({ month: `${m}-01`, count })),
      };
    }
    default:
      return { kind: 'text' as const, count: kisiler.length };
  }
}

/**
 * Sorular sekmesi. `surumSayilari`: sürüm → görünür cevap sayısı (atlanan hesabı).
 * `esik`: gösterim eşiği (isimlide kişi dökümü izniyle 0).
 * `tumCevaplayan`: soru kökü → cevap sınırı (O15) uygulanmadan cevaplayan sayısı. Henüz hiçbir cevabı
 * sayılmayan soru kartı "0 cevap" değil, eskisi gibi gerçek sayıyla "yetersiz" görünür (sayı eşik
 * altıdır: sınır eşiğe ulaşan birikimle açılır); değer yine verilmez.
 */
export function soruSonuclari(
  sorular: SoruMeta[],
  parcalar: CevapParcasi[],
  surumSayilari: ReadonlyMap<string, number>,
  esik: number,
  tumCevaplayan: ReadonlyMap<string, number> = new Map(),
) {
  const soruya = new Map<string, CevapParcasi[]>();
  for (const p of parcalar)
    soruya.set(p.lineage, [...(soruya.get(p.lineage) ?? []), p]);
  return sorular.map((q, i) => {
    const ps = soruya.get(q.lineage) ?? [];
    const sayilan = new Set(ps.map((p) => p.responseId)).size;
    const answered = sayilan || (tumCevaplayan.get(q.lineage) ?? 0);
    const gosterilen = q.versionIds.reduce(
      (n, v) => n + (surumSayilari.get(v) ?? 0),
      0,
    );
    const insufficient = answered > 0 && (sayilan === 0 || sayilan < esik);
    return {
      id: q.id,
      /** soru kökü (sürümden bağımsız): aksiyon bu kimlikle açılır (Faz 6) */
      lineage: q.lineage,
      no: i + 1,
      text: q.text,
      type: q.type,
      section: q.section ?? '',
      answered,
      skipped: q.conditional ? 0 : Math.max(0, gosterilen - answered),
      conditional: q.conditional,
      insufficient,
      ...(q.accept ? { accept: q.accept } : {}), // fotoğraf sorusu: belge de kabul ediyor mu
      data: sayilan && !insufficient ? veri(q, ps, esik) : null,
    };
  });
}
