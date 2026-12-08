// Raporun kaynakları (Faz 4 / 4.3b): gönderimler ve otomasyon kuralları. Saf, testli.
// Otomasyon her tetiklemede tek kişilik ayrı gönderim açar (Faz 3 / 3.11); raporda kural tek
// kaynaktır, yoksa gönderim seçici yüzlerce satır olurdu. Kaynak kimliği: gönderimde kendi
// numarası, kuralda "kural-<id>".
import { ikiliSinir, partiSiniri, raporEsigi } from './privacy-rules.js';

/** Başlamış bir gönderim, sayıları kapsamla daraltılmış (report-summary.repository). */
export interface DalgaSatiri {
  id: string;
  name: string;
  rule_id: string | null;
  rule_name: string | null;
  opens_at: Date | null;
  min_group: number;
  invited: number;
  sent: number;
  delivered: number;
  n: number;
  gorunur: number;
}

export interface Kaynak {
  id: string;
  name: string;
  start: Date | null;
  dalgalar: string[];
  minGroups: number[];
  invited: number;
  sent: number;
  delivered: number;
  n: number;
  gorunur: number;
}

export function kaynaklar(satirlar: DalgaSatiri[]): Kaynak[] {
  const out = new Map<string, Kaynak>();
  for (const d of satirlar) {
    const id = d.rule_id ? `kural-${d.rule_id}` : d.id;
    const k =
      out.get(id) ??
      ({
        id,
        name: d.rule_id ? (d.rule_name ?? d.name) : d.name,
        start: d.opens_at,
        dalgalar: [],
        minGroups: [],
        invited: 0,
        sent: 0,
        delivered: 0,
        n: 0,
        gorunur: 0,
      } satisfies Kaynak);
    k.dalgalar.push(d.id);
    k.minGroups.push(d.min_group);
    k.invited += d.invited;
    k.sent += d.sent;
    k.delivered += d.delivered;
    k.n += d.n;
    k.gorunur += d.gorunur;
    if (d.opens_at && (!k.start || d.opens_at < k.start)) k.start = d.opens_at;
    out.set(id, k);
  }
  return [...out.values()].sort(
    (a, b) =>
      (a.start?.getTime() ?? Infinity) - (b.start?.getTime() ?? Infinity),
  );
}

/**
 * Gönderim seçici açık mı: birden çok kaynak varsa; anonimde ayrıca HER kaynak eşik üstündeyse
 * (yoksa "tümü" ile "diğerleri" farkından kilitli kaynak bulunurdu).
 */
export function seciciAcik(ks: Kaynak[], anonim: boolean): boolean {
  if (ks.length < 2) return false;
  if (!anonim) return true;
  const esik = raporEsigi(ks.flatMap((k) => k.minGroups));
  return ks.every((k) => k.gorunur >= esik);
}

/** İstenen kaynak (yalnız seçici açıkken); yoksa tümü. */
export function secim(
  ks: Kaynak[],
  istenen: string | null,
  acik: boolean,
): { secili: Kaynak[]; waveId: string | null } {
  const bulunan =
    istenen && acik ? ks.find((k) => k.id === istenen) : undefined;
  return bulunan
    ? { secili: [bulunan], waveId: bulunan.id }
    : { secili: ks, waveId: null };
}

/** Tek kaynak seçiliyken ondan önce başlamış kaynak (KPI karşılaştırması). */
export function oncekiKaynak(
  ks: Kaynak[],
  waveId: string | null,
): Kaynak | null {
  if (!waveId) return null;
  const i = ks.findIndex((k) => k.id === waveId);
  return i > 0 ? ks[i - 1]! : null;
}

/** Kapsamdaki anonim cevap sayısı: gönderim × parti (report-summary.repository). */
export interface PartiSayisi {
  dalga: string;
  no: number;
  n: number;
}

/** Gönderim başına parti sınırı: gorunurSql bu iki diziyi eşleştirir. */
export interface PartiSiniri {
  dalgalar: string[];
  partiler: number[];
}

/**
 * Her kaynağın parti sınırını çıkarır (güvenlik O5): kaynağın partileri birlikte sayılır, sınır
 * kaynaktaki yeni cevaplar eşiğe ulaştıkça ilerler. Kaynakların görünür sayısı sınıra göre düşer;
 * böylece toplam görünüm kaynak görünümlerinin toplamıdır, aralarındaki fark da kimseyi ele vermez.
 */
export function sinirla(
  ks: Kaynak[],
  sayilar: readonly PartiSayisi[],
  esik: number,
): { ks: Kaynak[]; sinir: PartiSiniri } {
  const sinir: PartiSiniri = { dalgalar: [], partiler: [] };
  const yeni = ks.map((k) => {
    const dalgalar = new Set(k.dalgalar);
    const kendi = sayilar.filter((s) => dalgalar.has(s.dalga));
    const parti = new Map<number, number>();
    for (const s of kendi) parti.set(s.no, (parti.get(s.no) ?? 0) + s.n);
    const son = partiSiniri(
      [...parti].map(([no, n]) => ({ no, n })),
      esik,
    );
    const gizli = kendi.filter((s) => s.no > son).reduce((a, s) => a + s.n, 0);
    for (const d of k.dalgalar) {
      sinir.dalgalar.push(d);
      sinir.partiler.push(son);
    }
    return { ...k, gorunur: k.gorunur - gizli };
  });
  return { ks: yeni, sinir };
}

/** Görünür cevap sayısı (gönderim × parti) ve soruya cevap veren sayısı (+ soru kökü). */
export interface CevapSayisi {
  dalga: string;
  no: number;
  n: number;
  lineage?: string;
}

/** Soru kökü × gönderim başına parti sınırı (-1: o gönderimde sorunun hiçbir cevabı sayılmaz). */
export interface CevapSiniri {
  lineages: string[];
  dalgalar: string[];
  partiler: number[];
}

/** İsimli cevap dahil her partiyi kapsayan sınır (veritabanı int üst sınırı). */
export const HEPSI = 2147483647;

/**
 * Soru başına cevap sınırı (güvenlik O15). Partiler CEVAPLA açılır; isteğe bağlı soruyu bir partide
 * tek kişi cevaplamış olabilir ve kartın (puan, seçenek dağılımı) iki görüntüsü o kişiyi verirdi.
 * Her kaynak × soru için O13'teki ikili yürüyüş: soruya cevap verenler de eşiğe ulaşınca sınır ilerler.
 * `zamanli` false (kapanmış anket; kapanış kararı değişmez): yalnız durağan kural —
 * kaynakta soruya cevap veren eşiğe ulaştıysa hepsi, değilse hiçbiri sayılır (tek kişinin puanı
 * özet ortalamasına ya da boyut puanına girip kart farkından bulunmasın).
 */
export function cevapSinirlari(
  ks: Kaynak[],
  yanitlar: readonly CevapSayisi[],
  cevaplar: readonly CevapSayisi[],
  esik: number,
  zamanli: boolean,
): CevapSiniri {
  const out: CevapSiniri = { lineages: [], dalgalar: [], partiler: [] };
  for (const k of ks) {
    const dalgalar = new Set(k.dalgalar);
    const n = new Map<number, number>();
    for (const y of yanitlar)
      if (dalgalar.has(y.dalga)) n.set(y.no, (n.get(y.no) ?? 0) + y.n);
    const soru = new Map<string, Map<number, number>>();
    for (const c of cevaplar) {
      if (!dalgalar.has(c.dalga) || !c.lineage) continue;
      const m = soru.get(c.lineage) ?? new Map<number, number>();
      m.set(c.no, (m.get(c.no) ?? 0) + c.n);
      soru.set(c.lineage, m);
    }
    for (const [lineage, olcu] of soru) {
      let sinir: number;
      if (zamanli) {
        const nolar = new Set([...n.keys(), ...olcu.keys()]);
        sinir = ikiliSinir(
          [...nolar].map((no) => ({
            no,
            n: n.get(no) ?? 0,
            olcu: olcu.get(no) ?? 0,
          })),
          esik,
        );
        // İsimli cevaplar (parti 0) zaten görünür; anonimlerde sınır yukarıdaki yürüyüş
      } else {
        const toplam = [...olcu.values()].reduce((a, x) => a + x, 0);
        sinir = toplam >= esik ? HEPSI : -1;
      }
      for (const d of k.dalgalar) {
        out.lineages.push(lineage);
        out.dalgalar.push(d);
        out.partiler.push(sinir);
      }
    }
  }
  return out;
}
