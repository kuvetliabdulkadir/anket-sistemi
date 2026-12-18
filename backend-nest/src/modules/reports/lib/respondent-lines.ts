// Kişi bazlı ve soru bazlı döküm (Faz 4 / 4.7). Saf, testli. Sahte API: mock/handlers/reportRespondents.ts
//   - cevap okunur satırlara çevrilir (çoklu seçimde her seçenek bir satır); metinler servisten
//     maskeli gelir, ham yalnız "Ham yorum görme" izniyle istenen tabloda
//   - soru dökümü: cevap → o cevabı veren kişiler; sıralamada 1. sıradaki seçenek sayılır
import type { SoruMeta } from './question-meta.js';

/** Bir cevabın bir soruya ait satırı; metin (yorum) servisçe maskeli ya da ham doldurulur. */
export interface DokumParcasi {
  lineage: string;
  responseId: string;
  option: string | null;
  row: string | null;
  num: number | null;
  date: string | null;
  text: string | null;
  field: string | null;
}

export interface Kisi {
  id: string;
  name: string;
  unit: string;
}

export const METIN = ['short_text', 'long_text', 'multi_text', 'repeat_list'];
const SECIM = ['single', 'dropdown', 'yes_no', 'multi'];
const DIGER = '__other';

const tarih = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString('tr-TR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

const secenekAdi = (q: SoruMeta, p: DokumParcasi) => {
  if (p.option === DIGER) return p.text ? `Diğer: ${p.text}` : 'Diğer';
  return q.options.find((o) => o.value === p.option)?.label ?? p.option ?? '';
};

/** Tek değerin okunur hâli (ölçek, NPS, sayı, tarih). */
function deger(q: SoruMeta, p: DokumParcasi): string {
  if (q.type === 'date' && p.date) return tarih(p.date);
  if (q.type === 'photo') return String(p.num ?? 0) + (q.accept?.includes('document') ? ' dosya' : ' fotoğraf');
  const v = p.num ?? 0;
  if (q.type === 'number') return `${v}${q.unit ? ` ${q.unit}` : ''}`;
  const etiket = q.valueLabels?.[v - 1];
  return ['scale5', 'star', 'semantic_diff'].includes(q.type) && etiket
    ? `${v} — ${etiket}`
    : String(v);
}

/** Cevabın okunur satırları; boş geçildiyse null. */
export function satirlar(q: SoruMeta, ps: DokumParcasi[]): string[] | null {
  if (!ps.length) return null;
  const sirada = <T>(xs: T[], anahtar: (x: T) => number) =>
    [...xs].sort((a, b) => anahtar(a) - anahtar(b));
  let out: string[];
  if (SECIM.includes(q.type)) {
    const sira = (p: DokumParcasi) =>
      q.options.findIndex((o) => o.value === p.option);
    out = sirada(ps, sira).map((p) => secenekAdi(q, p));
  } else if (q.type === 'ranking') {
    out = sirada(ps, (p) => p.num ?? 0).map(
      (p) => `${p.num}. ${secenekAdi(q, p)}`,
    );
  } else if (q.type === 'matrix') {
    out = q.rows.flatMap((r) => {
      const p = ps.find((x) => x.row === r.key);
      return p ? [`${r.label}: ${p.num}`] : [];
    });
  } else if (q.type === 'multi_text') {
    const sira = (p: DokumParcasi) =>
      q.fields.findIndex((f) => f.id === p.field);
    out = sirada(ps, sira).flatMap((p) =>
      p.text
        ? [
            `${q.fields.find((f) => f.id === p.field)?.label ?? p.field ?? ''}: ${p.text}`,
          ]
        : [],
    );
  } else if (METIN.includes(q.type)) {
    out = ps.flatMap((p) => (p.text ? [p.text] : []));
  } else {
    out = [deger(q, ps[0]!)];
  }
  return out.length ? out : null;
}

export interface CevapGrubu {
  label: string;
  people: Kisi[];
}

/** Soru dökümü: yalnız en az bir kişinin verdiği cevaplar; kişiler ada göre. */
export function cevapGruplari(
  q: SoruMeta,
  kisiler: Kisi[],
  parcalar: ReadonlyMap<string, DokumParcasi[]>,
): CevapGrubu[] {
  const ps = (k: Kisi) => parcalar.get(k.id) ?? [];
  let out: CevapGrubu[];
  if (SECIM.includes(q.type) || q.type === 'ranking') {
    out = q.options.map((o) => ({
      label: q.type === 'ranking' ? `1. sırada: ${o.label}` : o.label,
      people: kisiler.filter((k) =>
        ps(k).some(
          (p) => p.option === o.value && (q.type !== 'ranking' || p.num === 1),
        ),
      ),
    }));
  } else if (q.type === 'matrix') {
    out = q.rows.flatMap((r) => {
      const deger = (k: Kisi) => ps(k).find((p) => p.row === r.key)?.num;
      const degerler = [
        ...new Set(kisiler.map(deger).filter((x) => x != null)),
      ].sort((a, b) => a! - b!);
      return degerler.map((v) => ({
        label: `${r.label}: ${v}`,
        people: kisiler.filter((k) => deger(k) === v),
      }));
    });
  } else {
    const anahtar = (p: DokumParcasi) => p.date ?? String(p.num);
    const ilk = new Map<string, DokumParcasi>();
    for (const k of kisiler) {
      const p = ps(k)[0];
      if (p && !ilk.has(anahtar(p))) ilk.set(anahtar(p), p);
    }
    const sirali = [...ilk.entries()].sort(([a], [b]) =>
      q.type === 'date' ? a.localeCompare(b) : Number(a) - Number(b),
    );
    out = sirali.map(([a, p]) => ({
      label: deger(q, p),
      people: kisiler.filter((k) => {
        const x = ps(k)[0];
        return x !== undefined && anahtar(x) === a;
      }),
    }));
  }
  return out
    .filter((g) => g.people.length)
    .map((g) => ({ ...g, people: adaGore(g.people) }));
}

export const adaGore = <T extends { name: string }>(xs: T[]) =>
  [...xs].sort((a, b) => a.name.localeCompare(b.name, 'tr'));
