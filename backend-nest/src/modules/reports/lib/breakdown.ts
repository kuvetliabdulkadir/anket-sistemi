// Karşılaştırma (kırılım) hesabı (Faz 4 / 4.5). Saf, testli. Sahte API: mock/handlers/reportBreakdown.ts
//   - ölçüt: genel ortalama | NPS sorusu | rapor etiketi | tek ölçek sorusu
//   - cevabı eşik altındaki grup "insufficient" (sayı ve değer yok)
//   - tamamlayıcı gizleme: gizlenenlerin toplamı eşiğe ulaşana kadar en küçük görünen de gizlenir
//     (sahte API yalnız "tek gizli grup" durumuna bakıyordu; 2+2 gibi iki küçük grup farktan bulunabiliyordu)
import type { SoruMeta } from './question-meta.js';
import { npsOf, OLCEK_TIPLERI, olcekPuani } from './report-summary.js';

export interface Olcu {
  id: string;
  label: string;
  kind: 'avg' | 'nps';
}

const r1 = (v: number) => Math.round(v * 10) / 10;
const kisa = (t: string) => (t.length > 48 ? `${t.slice(0, 46)}…` : t);
const olcek = (q: SoruMeta) => OLCEK_TIPLERI.includes(q.type);

/** Ölçüt listesi: genel ortalama, NPS soruları, etiketler, tek tek ölçek soruları. */
export function olculer(sorular: SoruMeta[]): Olcu[] {
  const etiketler = [
    ...new Set(
      sorular.filter((q) => olcek(q) && q.dimension).map((q) => q.dimension!),
    ),
  ];
  return [
    ...(sorular.some(olcek)
      ? [{ id: 'overall', label: 'Genel ortalama', kind: 'avg' as const }]
      : []),
    ...sorular
      .filter((q) => q.type === 'nps')
      .map((q) => ({
        id: `q:${q.id}`,
        label: `NPS — ${kisa(q.text)}`,
        kind: 'nps' as const,
      })),
    ...etiketler.map((t) => ({
      id: `tag:${t}`,
      label: `Boyut — ${t}`,
      kind: 'avg' as const,
    })),
    ...sorular.filter(olcek).map((q) => ({
      id: `q:${q.id}`,
      label: kisa(q.text),
      kind: 'avg' as const,
    })),
  ];
}

/** Ölçütün kullandığı sorular. */
export function olcuSorulari(sorular: SoruMeta[], olcu: string): SoruMeta[] {
  if (olcu.startsWith('q:'))
    return sorular.filter((q) => q.id === olcu.slice(2));
  if (olcu.startsWith('tag:'))
    return sorular.filter((q) => olcek(q) && q.dimension === olcu.slice(4));
  return sorular.filter(olcek);
}

export interface Puan {
  lineage: string;
  responseId: string;
  num: number;
}

/** Cevap kümesinin ölçüt değeri: NPS sorusunda skor, değilse 1–5 ortalaması. */
export function olcuDegeri(
  qs: SoruMeta[],
  puanlar: Puan[],
  cevaplar: ReadonlySet<string>,
): number | null {
  const byLin = new Map(qs.map((q) => [q.lineage, q]));
  const ilgili = puanlar.filter(
    (p) => cevaplar.has(p.responseId) && byLin.has(p.lineage),
  );
  if (qs.length === 1 && qs[0]!.type === 'nps') {
    return ilgili.length ? npsOf(ilgili.map((p) => p.num)).score : null;
  }
  const xs = ilgili
    .map((p) => olcekPuani(byLin.get(p.lineage)!, p.num))
    .filter((x): x is number => x !== null);
  return xs.length ? r1(xs.reduce((a, b) => a + b, 0) / xs.length) : null;
}

export interface Grup {
  id: string;
  label: string;
  cevaplar: Set<string>;
  hasChildren: boolean;
}

export interface Satir {
  id: string;
  label: string;
  n: number | null;
  value: number | null;
  hidden: 'insufficient' | 'complement' | null;
  hasChildren: boolean;
}

/**
 * Grup satırları: eşik altı ve tamamlayıcı gizleme; görünenler değere göre, gizliler sonda.
 * `olcuCevapli`: gruptaki cevaplardan ÖLÇÜYE gerçekten cevap verenlerin sayısı. İsteğe bağlı/koşullu
 * soruda grup eşiği geçse de değer birkaç kişiden hesaplanabilir: 1..eşik-1 kişiyse satır gizlenir,
 * tamamlayıcı gizleme de bu sayıyla yapılır (hiç cevap veren yoksa değer zaten boştur).
 */
export function satirlar(
  gruplar: Grup[],
  deger: (g: Grup) => number | null,
  esik: number,
  olcuCevapli?: (g: Grup) => number,
): Satir[] {
  const rows = gruplar
    .filter((g) => g.cevaplar.size > 0)
    .map((g) => {
      const olcu = olcuCevapli ? olcuCevapli(g) : 0;
      const az = g.cevaplar.size < esik || (olcu > 0 && olcu < esik);
      return {
        satir: {
          id: g.id,
          label: g.label,
          n: az ? null : g.cevaplar.size,
          value: az ? null : deger(g),
          hidden: az ? ('insufficient' as const) : null,
          hasChildren: !az && g.hasChildren,
        } as Satir,
        boyut: g.cevaplar.size,
        olcu,
      };
    });
  const gizli = (f: (r: (typeof rows)[number]) => number) =>
    rows.filter((r) => r.satir.hidden).reduce((n, r) => n + f(r), 0);
  // Gizlilerin toplamı da eşik altındaysa "genel − görünenler" farkı onları ele verir: cevap
  // sayısı için, ölçüye cevap veren varsa onların sayısı için de ayrı ayrı bakılır.
  const eksik = (): 'cevap' | 'olcu' | null => {
    if (gizli((r) => r.boyut) < esik) return 'cevap';
    const o = gizli((r) => r.olcu);
    return o > 0 && o < esik ? 'olcu' : null;
  };
  while (rows.some((r) => r.satir.hidden)) {
    const neden = eksik();
    if (!neden) break;
    const enKucuk = rows
      .filter((r) => !r.satir.hidden && (neden === 'cevap' || r.olcu > 0))
      .sort((a, b) => (neden === 'cevap' ? a.boyut - b.boyut : a.olcu - b.olcu))[0];
    if (!enKucuk) break;
    enKucuk.satir = {
      ...enKucuk.satir,
      n: null,
      value: null,
      hidden: 'complement',
      hasChildren: false,
    };
  }
  return rows
    .map((r) => r.satir)
    .sort(
      (a, b) =>
        (a.hidden ? 1 : 0) - (b.hidden ? 1 : 0) ||
        (b.value ?? 0) - (a.value ?? 0),
    );
}

export interface Birim {
  id: string;
  name: string;
  path: string;
  parentId: string | null;
}

/** Yol `ust` düğümünün altında mı (kendisi dahil)? */
export const altinda = (yol: string, ust: string) =>
  yol === ust || yol.startsWith(`${ust}.`);

/**
 * Birim ağacında bir düğümün grupları: her alt birim (alt ağacıyla) bir grup; düğümün kendisine
 * doğrudan bağlı cevaplar da ayrı grup olur (yoksa "toplam − satırlar" onları ele verirdi).
 * `ust` null: kök düzeyi (birden çok kök birim varsa).
 */
export function birimGruplari(
  birimler: Birim[],
  ust: Birim | null,
  cevaplar: { responseId: string; path: string }[],
): Grup[] {
  const cocuk = birimler.filter((b) => b.parentId === (ust?.id ?? null));
  const torunuVar = new Set(birimler.map((b) => b.parentId));
  const gruplar: Grup[] = cocuk.map((b) => ({
    id: b.id,
    label: b.name,
    cevaplar: new Set(
      cevaplar.filter((c) => altinda(c.path, b.path)).map((c) => c.responseId),
    ),
    hasChildren: torunuVar.has(b.id),
  }));
  if (ust) {
    gruplar.push({
      id: ust.id,
      label: ust.name,
      cevaplar: new Set(
        cevaplar.filter((c) => c.path === ust.path).map((c) => c.responseId),
      ),
      hasChildren: false,
    });
  }
  return gruplar;
}

/** Kökten düğüme yol (breadcrumb). */
export function yolBul(
  birimler: Birim[],
  id: string,
): { id: string; label: string }[] {
  const byId = new Map(birimler.map((b) => [b.id, b]));
  const out: { id: string; label: string }[] = [];
  for (
    let b = byId.get(id);
    b;
    b = b.parentId ? byId.get(b.parentId) : undefined
  ) {
    out.unshift({ id: b.id, label: b.name });
  }
  return out;
}

/**
 * Adresle doğrudan istenen birime inilebilir mi: başlangıçtan hedefe her düzeyde hedefin
 * atası görünür satır olmalı. Gizli satırın (eşik altı / tamamlayıcı) içine inilirse toplamı
 * görünür, üst toplamdan çıkarılınca gizli grubun puanı bulunurdu.
 * `baslangic`: tek kök birim (o da yolun ilk elemanıdır); null ise kök düzeyi.
 */
export function inilebilir(
  birimler: Birim[],
  baslangic: Birim | null,
  hedef: Birim,
  cevaplar: { responseId: string; path: string }[],
  esik: number,
): boolean {
  const byId = new Map(birimler.map((b) => [b.id, b]));
  const zincir = yolBul(birimler, hedef.id).map((x) => byId.get(x.id)!);
  let ust: Birim | null = null;
  for (const b of zincir) {
    if (b.id === baslangic?.id) {
      ust = b;
      continue;
    }
    const kapsam = ust ? cevaplar.filter((c) => altinda(c.path, ust!.path)) : cevaplar;
    const satir = satirlar(birimGruplari(birimler, ust, kapsam), () => null, esik).find(
      (r) => r.id === b.id,
    );
    // Cevapsız birim satırda yoktur; içinde gösterilecek bir şey de yoktur
    if (satir?.hidden) return false;
    ust = b;
  }
  return true;
}
