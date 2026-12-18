// Soru kartının üst bilgisi (Faz 4 / 4.4). Saf, testli.
// Seçili gönderimler farklı sürümlerde olabilir: aynı soru (lineage) tek kart olur, metin/seçenek/sıra
// en yeni sürümden alınır. Seçenek ve matris satırı sürümler arasında editör kimliğiyle eşleşir.
import { kabulTurleri, type KabulTuru } from '../../settings/photo-policy.js';

export interface SoruSatiri {
  id: string; // editör kimliği (settings.id), yoksa lineage
  lineage: string;
  versionId: string;
  type: string;
  text: string;
  section: string | null;
  /** rapor etiketi */
  dimension: string | null;
  sort: number;
  reverse: boolean;
  settings: Record<string, unknown>;
  options: { value: string; label: string; isOther: boolean }[];
  rows: { key: string; label: string }[];
  conditional: boolean;
}

export interface SoruMeta extends Omit<SoruSatiri, 'versionId' | 'settings'> {
  /** bu sorunun bulunduğu sürümler (atlanan sayısı için) */
  versionIds: string[];
  points: number;
  unit: string;
  labels: string[];
  /** yalnız açıkça yazılmış değer etiketleri (döküm satırında "4 — İyi") */
  valueLabels: string[] | null;
  /** çoklu metin alanları */
  fields: { id: string; label: string }[];
  /** yalnız fotoğraf sorusunda: kabul edilen türler (photo / document) */
  accept?: KabulTuru[];
}

/** settings.fields → {id, label}; biçimi bozuk alanlar atlanır. */
function alanlar(v: unknown): { id: string; label: string }[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((f: { id?: unknown; label?: unknown }) =>
    typeof f?.id === 'string' && typeof f?.label === 'string'
      ? [{ id: f.id, label: f.label }]
      : [],
  );
}

const metinDizisi = (v: unknown): string[] | null =>
  Array.isArray(v) && v.every((x) => typeof x === 'string') ? v : null;

/** Ölçek etiketleri: değer etiketleri tam ise onlar; değilse uçlarda sol/sağ, arada sayı. */
export function etiketler(
  settings: Record<string, unknown>,
  nokta: number,
): string[] {
  const deger = metinDizisi(settings.valueLabels);
  if (deger && deger.length === nokta) return deger;
  const uc = settings.scaleLabels as
    { left?: unknown; right?: unknown } | undefined;
  const sol = typeof uc?.left === 'string' ? uc.left : null;
  const sag = typeof uc?.right === 'string' ? uc.right : null;
  return Array.from({ length: nokta }, (_, i) =>
    i === 0 && sol !== null
      ? sol
      : i === nokta - 1 && sag !== null
        ? sag
        : String(i + 1),
  );
}

export function noktaSayisi(
  type: string,
  settings: Record<string, unknown>,
): number {
  if (type !== 'semantic_diff') return 5;
  const p = Number(settings.points);
  return p === 7 ? 7 : 5;
}

/** Sürüm satırlarını lineage başına tek karta indirir; anket sırasına dizer. */
export function soruBirlestir(satirlar: SoruSatiri[]): SoruMeta[] {
  const gruplar = new Map<string, SoruSatiri[]>();
  for (const s of satirlar) {
    const g = gruplar.get(s.lineage) ?? [];
    g.push(s);
    gruplar.set(s.lineage, g);
  }
  const out = [...gruplar.values()].map((g) => {
    const enYeni = g.reduce((a, b) =>
      BigInt(b.versionId) > BigInt(a.versionId) ? b : a,
    );
    const nokta = noktaSayisi(enYeni.type, enYeni.settings);
    const { versionId: _v, settings, ...ust } = enYeni;
    return {
      meta: {
        ...ust,
        conditional: g.some((s) => s.conditional),
        versionIds: [...new Set(g.map((s) => s.versionId))],
        points: nokta,
        unit: typeof settings.unit === 'string' ? settings.unit : '',
        labels: etiketler(settings, nokta),
        valueLabels: metinDizisi(settings.valueLabels),
        fields: alanlar(settings.fields),
        ...(enYeni.type === 'photo' ? { accept: [...kabulTurleri(settings.accept)] } : {}),
      } satisfies SoruMeta,
      surum: BigInt(enYeni.versionId),
    };
  });
  // En yeni sürümün sırası esas; eski sürümde kalmış soru kendi sürümündeki sırayla araya girer
  out.sort((a, b) => a.meta.sort - b.meta.sort || (a.surum > b.surum ? -1 : 1));
  return out.map((x) => x.meta);
}
