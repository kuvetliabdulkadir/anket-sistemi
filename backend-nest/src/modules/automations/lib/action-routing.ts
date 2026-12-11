// Aksiyon kuralı doğrulaması ve yönlendirme çözümü (saf kısım, birim testli).
// Yönlendirme: sıralı satırlar, İLK uyan kazanır; son satır varsayılan olmak zorunda.
export const KOSUL_TURLERI = ['low_score', 'follow_up_yes', 'report_low_score'] as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const HEDEF_TURLERI = ['user', 'unit_manager', 'respondent_unit_manager', 'field_person'] as const;
export const YOL_SINIRI = 20;

/** report_low_score: lineage = soru kökü, minN = en az cevap (rapor eşiğinin altına inilemez, serviste de korunur) */
export interface Kosul { kind: (typeof KOSUL_TURLERI)[number]; threshold?: number; minN?: number; lineage?: string }
export interface Eslesme { kind: 'default' | 'field' | 'unit'; field?: string; value?: string; unitId?: string }
export interface YolSatiri {
  position: number;
  match: Eslesme;
  targetKind: (typeof HEDEF_TURLERI)[number];
  targetUserId: string | null;
  targetUnitId: string | null;
  targetField: string | null;
}
/** Çözümün bağlamı: olayın alanları ve cevaplayanın birim yolu (anonimde null) */
export interface YolBaglami { attributes: Record<string, unknown>; respondentUnitPath: string | null; unitPaths: ReadonlyMap<string, string> }

/** Koşulu denetler; geçerliyse temiz hâlini, değilse null döner. low_score için eşik 0-10. */
export function kosulTemizle(ham: unknown): Kosul | null {
  const k = ham as Partial<Kosul> | null;
  if (!k || !KOSUL_TURLERI.includes(k.kind as Kosul['kind'])) return null;
  if (k.kind === 'follow_up_yes') return { kind: 'follow_up_yes' };
  const t = Number(k.threshold);
  if (k.kind === 'report_low_score') {
    const n = Number(k.minN);
    // Eşik: NPS/ortalama için 0-10; minN 5-10000 (5 = kurumun en küçük gizlilik eşiği)
    if (!Number.isFinite(t) || t < 0 || t > 10 || !Number.isInteger(n) || n < 5 || n > 10000) return null;
    if (typeof k.lineage !== 'string' || !UUID.test(k.lineage)) return null;
    return { kind: 'report_low_score', threshold: t, minN: n, lineage: k.lineage.toLowerCase() };
  }
  return Number.isFinite(t) && t >= 0 && t <= 10 ? { kind: 'low_score', threshold: t } : null;
}

/** Yolları denetler: ilk hata alanı ('routes' | 'default') ya da null. */
export function yolHatasi(yollar: readonly YolSatiri[]): 'routes' | 'default' | null {
  if (!yollar.length || yollar.length > YOL_SINIRI) return 'routes';
  const son = yollar[yollar.length - 1];
  if (son.match.kind !== 'default') return 'default';
  for (const y of yollar.slice(0, -1)) {
    if (y.match.kind === 'default') return 'default'; // varsayılan yalnız sonda
    if (y.match.kind === 'field' && (!y.match.field || !y.match.value)) return 'routes';
    if (y.match.kind === 'unit' && !y.match.unitId) return 'routes';
  }
  return null;
}

/** Satır bağlama uyuyor mu? Alan karşılaştırması harf duyarsız; birim eşleşmesi alt ağacı kapsar. */
export function uyar(m: Eslesme, b: YolBaglami): boolean {
  if (m.kind === 'default') return true;
  if (m.kind === 'field') {
    const v = b.attributes[m.field ?? ''];
    return v != null && String(v).toLocaleLowerCase('tr') === String(m.value ?? '').toLocaleLowerCase('tr');
  }
  const yol = b.respondentUnitPath;
  const hedef = b.unitPaths.get(m.unitId ?? '');
  return !!yol && !!hedef && (yol === hedef || yol.startsWith(`${hedef}.`));
}

/**
 * İlk uyan satır. Anonim bağlamda (respondentUnitPath null) 'respondent_unit_manager' hedefli satır atlanır,
 * sonraki satıra geçilir; varsayılan hep uyar. Hiç satır yoksa null.
 */
export function yolCoz(yollar: readonly YolSatiri[], b: YolBaglami): YolSatiri | null {
  for (const y of [...yollar].sort((a, c) => a.position - c.position)) {
    if (y.targetKind === 'respondent_unit_manager' && !b.respondentUnitPath) continue;
    if (uyar(y.match, b)) return y;
  }
  return null;
}

/** Tekil sayısal cevabı 0–10 ölçeğine çevirir (ters puanlı ölçek/yıldızda 6 - değer). */
export function tekilPuan10(tip: string | undefined, deger: number, reverse = false): number | null {
  if (tip === 'nps') return deger;
  if (tip === 'scale5' || tip === 'star') return (reverse ? 6 - deger : deger) * 2;
  return null;
}

export interface DusukSoru {
  key: string;
  raw: number;
  score10: number;
  type: string;
  reverse: boolean;
}

/** Eşiğin altında kalan sayısal soruları döner (en düşük puan önce). */
export function dusukSorular(
  threshold: number,
  answers: Record<string, unknown>,
  tipler: ReadonlyMap<string, string>,
  tersler?: ReadonlySet<string>,
): DusukSoru[] {
  const out: DusukSoru[] = [];
  for (const [kimlik, deger] of Object.entries(answers)) {
    const tip = tipler.get(kimlik);
    if (!tip || typeof deger !== 'number') continue;
    const rev = tersler?.has(kimlik) === true;
    const score10 = tekilPuan10(tip, deger, rev);
    if (score10 !== null && score10 < threshold) out.push({ key: kimlik, raw: deger, score10, type: tip, reverse: rev });
  }
  return out.sort((a, b) => a.score10 - b.score10);
}

/**
 * Tek cevabın koşulu sağlayıp sağlamadığı. low_score: NPS (0-10) ya da 5'li ölçek/yıldız (ters puanlıysa 6 - değer,
 * ×2 ile 10 üzerinden) cevaplarından EN DÜŞÜĞÜ eşiğin ALTINDAYSA; follow_up_yes: "iletişime geçelim" cevabı evet.
 */
export function kosulSaglandi(
  k: Kosul,
  answers: Record<string, unknown>,
  tipler: ReadonlyMap<string, string>,
  tersler?: ReadonlySet<string>,
): boolean {
  if (k.kind === 'report_low_score') return false; // toplu kural tek cevapta değerlendirilmez
  if (k.kind === 'follow_up_yes') return answers['__consent'] === 'yes';
  return dusukSorular(k.threshold ?? 0, answers, tipler, tersler).length > 0;
}

/**
 * Rapor puanını 0-10'a çevirir (eşik hep 0-10): ortalama 1-5 ölçeğindedir (×2, tek cevap tetikleyicisiyle aynı),
 * NPS -100..100'dür ((skor+100)/20).
 */
export function puan10(metric: 'avg' | 'nps', score: number): number {
  return metric === 'nps' ? (score + 100) / 20 : score * 2;
}

/** Kuralsız otomatik tekil aksiyon için birleşik tür, başlık ve açıklama üretir (saf). */
export function otomatikAksiyonMetni(v: {
  anketBasligi: string;
  threshold: number;
  dusukler: readonly DusukSoru[];
  contactConsent: 'yes' | 'no' | null;
  etiketler?: ReadonlyMap<string, string>;
}): { autoKind: 'low_score' | 'follow_up'; title: string; description: string | null } | null {
  const dusuk = v.dusukler.length > 0;
  const iletisim = v.contactConsent === 'yes';
  if (!dusuk && !iletisim) return null;

  const autoKind: 'low_score' | 'follow_up' = dusuk ? 'low_score' : 'follow_up';
  const title =
    dusuk && iletisim
      ? `Düşük puan + İletişim isteği: ${v.anketBasligi}`
      : dusuk
        ? `Düşük puan: ${v.anketBasligi}`
        : `Müşteri iletişim istiyor: ${v.anketBasligi}`;

  const satirlar: string[] = [];
  if (dusuk) {
    const ozet = v.dusukler
      .slice(0, 5)
      .map((d) => {
        const ad = v.etiketler?.get(d.key) ?? d.key;
        const olcek = d.type === 'nps' ? `${d.raw}/10` : `${d.raw}/5${d.reverse ? ' (ters)' : ''}`;
        return `• ${ad}: ${olcek}`;
      })
      .join('\n');
    satirlar.push(`Eşik altı puanlar (< ${v.threshold}/10):\n${ozet}`);
  }
  if (v.contactConsent === 'yes') satirlar.push('İletişim isteği: Evet (müşteri aranmak istiyor)');
  else if (v.contactConsent === 'no') satirlar.push('İletişim isteği: Hayır (müşteri aranmak istemiyor)');

  return { autoKind, title, description: satirlar.length ? satirlar.join('\n\n') : null };
}
