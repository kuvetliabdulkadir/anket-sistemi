// Raporun kaynakları (Faz 4 / 4.3b): gönderimler ve otomasyon kuralları. Saf, testli.
// Otomasyon her tetiklemede tek kişilik ayrı gönderim açar (Faz 3 / 3.11); raporda kural tek
// kaynaktır, yoksa gönderim seçici yüzlerce satır olurdu. Kaynak kimliği: gönderimde kendi
// numarası, kuralda "kural-<id>".
import { raporEsigi } from './privacy-rules.js';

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
