// Anket belgesinin sunucu tarafı doğrulaması (Faz 2 / Adım 2.4). Saf dosya: veritabanı yok.
//
// İki ayrı kontrol var:
//   1. yapiHatasi  — HER KAYITTA. Belgenin biçimi bozuk mu (bilinmeyen tip, dizi olmayan
//                    questions, tekrarlanan kimlik...). Taslak eksik olabilir ama bozuk olamaz;
//                    bozuk belge yayında ve doldurma ekranında patlar.
//   2. sorunlar    — YAYINDA (2.5). İçerik tamam mı (boş metin, az seçenek, bozuk mantık...).
//                    Panelin editor/validate.ts dosyasıyla BİREBİR aynı kurallar ve kodlar;
//                    panel uyarıyı erken gösterir, son söz sunucuda. Biri değişirse öteki de.

import { EVET_HAYIR } from './survey-publish.js';
import { dosyaSinirlari, FOTO_SORU_TAVANI, KABUL_TURLERI } from '../../settings/photo-policy.js';

/** 17 soru tipi ve her tipin mantık kuralında izin verilen işlemleri (panel typeMeta.ts). */
export const TIP_ISLEMLERI = {
  single: ['in', 'not_in', 'answered'],
  multi: ['in', 'not_in', 'answered'],
  dropdown: ['in', 'not_in', 'answered'],
  yes_no: ['in', 'answered'],
  scale5: ['in', 'gt', 'lt', 'answered'],
  star: ['in', 'gt', 'lt', 'answered'],
  nps: ['gt', 'lt', 'in', 'answered'],
  semantic_diff: ['in', 'gt', 'lt', 'answered'],
  matrix: ['answered'],
  ranking: ['answered'],
  short_text: ['answered'],
  long_text: ['answered'],
  photo: ['answered'],
  multi_text: ['answered'],
  repeat_list: ['answered'],
  number: ['gt', 'lt', 'answered'],
  date: ['answered'],
} as const satisfies Record<string, readonly string[]>;

export type SoruTipi = keyof typeof TIP_ISLEMLERI;
const ISLEMLER = new Set(['in', 'not_in', 'gt', 'lt', 'answered']);

/** Sınırlar: kötü niyetli ya da bozuk istemciye karşı. Panel bunlara hiç yaklaşmıyor. */
export const SINIR = { soru: 300, secenek: 100, satir: 100, kural: 50, metin: 2000, kimlik: 100 } as const;

/* ---------- 1. Yapı ---------- */

const nesne = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const metin = (x: unknown, enCok: number = SINIR.metin): x is string => typeof x === 'string' && x.length <= enCok;
const kimlik = (x: unknown): x is string => typeof x === 'string' && x.length > 0 && x.length <= SINIR.kimlik;

/** {id, label} listesi (seçenek, matris satırı, çoklu metin alanı). */
function etiketListesi(x: unknown, enCok: number): boolean {
  return Array.isArray(x) && x.length <= enCok && x.every((o) => nesne(o) && kimlik(o.id) && metin(o.label));
}

/**
 * Belgenin bozuk olduğu İLK yeri verir ("sections[1].questions[0].type"); sorun yoksa null.
 * Bilinmeyen ek alanlara dokunmaz: editör ileride alan ekleyebilir.
 */
export function yapiHatasi(sections: unknown[]): string | null {
  const bolumKimlikleri = new Set<string>();
  const soruKimlikleri = new Set<string>();
  let soruSayisi = 0;

  for (const [i, s] of sections.entries()) {
    const yer = `sections[${i}]`;
    if (!nesne(s)) return yer;
    if (!kimlik(s.id) || bolumKimlikleri.has(s.id)) return `${yer}.id`;
    bolumKimlikleri.add(s.id);
    if (!metin(s.title, 500)) return `${yer}.title`;
    if (!Array.isArray(s.questions)) return `${yer}.questions`;

    for (const [j, q] of s.questions.entries()) {
      const qy = `${yer}.questions[${j}]`;
      if (++soruSayisi > SINIR.soru) return qy;
      if (!nesne(q)) return qy;
      if (!kimlik(q.id) || soruKimlikleri.has(q.id)) return `${qy}.id`;
      soruKimlikleri.add(q.id);
      if (typeof q.type !== 'string' || !(q.type in TIP_ISLEMLERI)) return `${qy}.type`;
      if (!metin(q.text)) return `${qy}.text`;
      if (q.type === 'photo' && q.maxItems !== undefined && (!Number.isInteger(q.maxItems) || (q.maxItems as number) < 1 || (q.maxItems as number) > FOTO_SORU_TAVANI)) return `${qy}.maxItems`;
      if (q.type === 'photo' && q.maxDocs !== undefined && (!Number.isInteger(q.maxDocs) || (q.maxDocs as number) < 1 || (q.maxDocs as number) > FOTO_SORU_TAVANI)) return `${qy}.maxDocs`;
      if (q.type === 'photo' && q.accept !== undefined && (!Array.isArray(q.accept) || q.accept.length === 0 || new Set(q.accept).size !== q.accept.length || !q.accept.every((x) => (KABUL_TURLERI as readonly unknown[]).includes(x)))) return `${qy}.accept`;
      if (q.required !== undefined && typeof q.required !== 'boolean') return `${qy}.required`;
      if (q.options !== undefined && !etiketListesi(q.options, SINIR.secenek)) return `${qy}.options`;
      if (q.rows !== undefined && !etiketListesi(q.rows, SINIR.satir)) return `${qy}.rows`;
      if (q.fields !== undefined && !etiketListesi(q.fields, SINIR.satir)) return `${qy}.fields`;
      if (q.logic !== undefined && !mantikBicimi(q.logic)) return `${qy}.logic`;
    }
  }
  return null;
}

function mantikBicimi(x: unknown): boolean {
  if (!nesne(x)) return false;
  if (x.match !== 'all' && x.match !== 'any') return false;
  if (!Array.isArray(x.rules) || x.rules.length > SINIR.kural) return false;
  return x.rules.every(
    (r) =>
      nesne(r) &&
      kimlik(r.questionId) &&
      typeof r.op === 'string' &&
      ISLEMLER.has(r.op) &&
      (r.values === undefined ||
        (Array.isArray(r.values) && r.values.every((v) => typeof v === 'string' || typeof v === 'number'))),
  );
}

/* ---------- 2. İçerik (yayın öncesi) ---------- */

/** Panelin IssueCode listesiyle aynı. */
export type SorunKodu =
  | 'NO_QUESTIONS' | 'SECTION_EMPTY' | 'SECTION_TITLE_EMPTY'
  | 'TEXT_EMPTY' | 'OPTIONS_FEW' | 'OPTION_EMPTY' | 'OPTION_DUPLICATE' | 'YES_NO_COUNT'
  | 'ROWS_EMPTY' | 'FIELDS_EMPTY' | 'SELECT_RANGE' | 'NUMBER_RANGE' | 'DATE_RANGE'
  | 'LOGIC_BROKEN' | 'LOGIC_INCOMPLETE' | 'ANON_CONTACT_FORMAT'
  | 'THRESHOLD_RANGE' | 'REFRESH_LOW' | 'PHOTO_MAX';

export interface Sorun {
  level: 'error' | 'warning';
  code: SorunKodu;
  questionId?: string;
  sectionId?: string;
  number?: number;
}

/** Eşik sınırları (K5: şirket cevap verene kadar 5–10). */
export interface EsikSiniri {
  thresholdFloor: number;
  thresholdMax: number;
  /** Ayarlar → Genel'deki soru başına fotoğraf sınırı; verilmezse denetlenmez. */
  photoMax?: number;
}

/** Yapı kontrolünden geçmiş belgedeki soru (yalnız kullanılan alanlar). */
interface Soru {
  id: string;
  type: SoruTipi;
  text: string;
  maxItems?: number;
  maxDocs?: number;
  options?: { id: string; label: string }[];
  rows?: { id: string; label: string }[];
  fields?: { id: string; label: string }[];
  minSelect?: number;
  maxSelect?: number;
  min?: number;
  max?: number;
  minDate?: string;
  maxDate?: string;
  points?: number;
  format?: string;
  logic?: { match: 'all' | 'any'; rules: { questionId: string; op: string; values?: (string | number)[] }[] };
}

interface Bolum {
  id: string;
  title: string;
  questions: Soru[];
}

const SECIMLI = new Set(['single', 'multi', 'dropdown', 'ranking']);
const UYARILAR = new Set<SorunKodu>(['ANON_CONTACT_FORMAT', 'SECTION_EMPTY']);

/** Mantık kuralında seçilebilecek değerler (panel typeMeta.ts logicValues). */
function mantikDegerleri(q: Soru): (string | number)[] {
  if (q.type === 'yes_no') return (q.options?.length ? q.options : EVET_HAYIR).map((o) => o.id); // seçeneksiz: yayındaki varsayılan
  if (q.options && ['single', 'multi', 'dropdown'].includes(q.type)) return q.options.map((o) => o.id);
  const aralik = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  if (q.type === 'scale5' || q.type === 'star') return aralik(1, 5);
  if (q.type === 'semantic_diff') return aralik(1, q.points ?? 5);
  if (q.type === 'nps') return aralik(0, 10);
  return [];
}

/** Kural bozuk mu: bakılan soru yok/sonra geliyor, işlem tipe uymuyor, değer eksik ya da silinmiş. */
function kuralBozuk(r: { questionId: string; op: string; values?: (string | number)[] }, onceki: Soru[]): boolean {
  const ref = onceki.find((q) => q.id === r.questionId);
  if (!ref) return true;
  if (!(TIP_ISLEMLERI[ref.type] as readonly string[]).includes(r.op)) return true;
  const vals = r.values ?? [];
  if (r.op === 'answered') return false;
  if (vals.length === 0) return false; // değer seçilmemiş: bozuk değil, eksik (kuralEksik)
  if (r.op === 'gt' || r.op === 'lt') return vals.length !== 1 || Number.isNaN(Number(vals[0]));
  const izinli = new Set(mantikDegerleri(ref).map(String));
  return vals.some((v) => !izinli.has(String(v)));
}

/** Değeri henüz seçilmemiş kural (panel logicText.ts isRuleIncomplete ile aynı). */
function kuralEksik(r: { questionId: string; op: string; values?: (string | number)[] }, onceki: Soru[]): boolean {
  const ref = onceki.find((q) => q.id === r.questionId);
  if (!ref || r.op === 'answered' || !(TIP_ISLEMLERI[ref.type] as readonly string[]).includes(r.op)) return false;
  return (r.values ?? []).length === 0;
}

const bos = (s: string | undefined) => !(s ?? '').trim();

function soruSorunlari(q: Soru, onceki: Soru[], anonim: boolean): SorunKodu[] {
  const out: SorunKodu[] = [];
  if (bos(q.text)) out.push('TEXT_EMPTY');
  if (SECIMLI.has(q.type)) {
    const ops = q.options ?? [];
    if (ops.length < 2) out.push('OPTIONS_FEW');
    if (ops.some((o) => bos(o.label))) out.push('OPTION_EMPTY');
    const etiketler = ops.map((o) => o.label.trim().toLocaleLowerCase('tr')).filter(Boolean);
    if (new Set(etiketler).size !== etiketler.length) out.push('OPTION_DUPLICATE');
  }
  if (q.type === 'yes_no') {
    // Alan yok/boş liste: yayında varsayılan yes/no (eski şablon). Dolu listede tam iki seçenek.
    const ops = q.options ?? [];
    if (ops.length && ops.length !== 2) out.push('YES_NO_COUNT');
    if (ops.some((o) => bos(o.label))) out.push('OPTION_EMPTY');
  }
  if (q.type === 'matrix' && (!(q.rows ?? []).length || (q.rows ?? []).some((r) => bos(r.label)))) out.push('ROWS_EMPTY');
  if (q.type === 'multi_text' && (!(q.fields ?? []).length || (q.fields ?? []).some((f) => bos(f.label)))) {
    out.push('FIELDS_EMPTY');
  }
  if (q.type === 'multi' && q.minSelect && q.maxSelect && q.minSelect > q.maxSelect) out.push('SELECT_RANGE');
  if (q.type === 'number' && q.min != null && q.max != null && q.min > q.max) out.push('NUMBER_RANGE');
  if (q.type === 'date' && q.minDate && q.maxDate && q.minDate > q.maxDate) out.push('DATE_RANGE');
  if (q.logic?.rules.some((r) => kuralBozuk(r, onceki))) out.push('LOGIC_BROKEN');
  if (q.logic?.rules.some((r) => kuralEksik(r, onceki))) out.push('LOGIC_INCOMPLETE');
  if (anonim && q.type === 'short_text' && (q.format === 'email' || q.format === 'phone')) out.push('ANON_CONTACT_FORMAT');
  return out;
}

/**
 * Yayın öncesi sorunlar (panel findIssues ile aynı sıra ve kodlar). "error" yayını engeller,
 * "warning" engellemez. Belge yapiHatasi'ndan geçmiş olmalı.
 */
export function sorunlar(
  doc: { sections: unknown[]; settings: Record<string, unknown> },
  sinir: EsikSiniri,
): Sorun[] {
  const out: Sorun[] = [];
  const bolumler = doc.sections as Bolum[];
  if (bolumler.every((s) => s.questions.length === 0)) out.push({ level: 'error', code: 'NO_QUESTIONS' });

  const st = doc.settings as { privacy?: string; threshold?: number; refreshEvery?: number };
  const anonim = st.privacy === 'anonymous';
  const esik = Number(st.threshold);
  if (anonim && (!Number.isFinite(esik) || esik < sinir.thresholdFloor || esik > sinir.thresholdMax)) {
    out.push({ level: 'error', code: 'THRESHOLD_RANGE' });
  }
  if (anonim && Number(st.refreshEvery) < esik) out.push({ level: 'error', code: 'REFRESH_LOW' });

  const onceki: Soru[] = [];
  let n = 0;
  for (const s of bolumler) {
    if (bos(s.title)) out.push({ level: 'error', code: 'SECTION_TITLE_EMPTY', sectionId: s.id });
    if (!s.questions.length && bolumler.length > 1) out.push({ level: 'warning', code: 'SECTION_EMPTY', sectionId: s.id });
    for (const q of s.questions) {
      n++;
      for (const code of soruSorunlari(q, onceki, anonim)) {
        out.push({ level: UYARILAR.has(code) ? 'warning' : 'error', code, questionId: q.id, number: n });
      }
      // Ayar sonradan düşürüldüyse eski taslak, yeni sınırı aşan sayıyla yayınlanmaz
      if (q.type === 'photo' && sinir.photoMax !== undefined
        && Math.max(dosyaSinirlari(q).photo, dosyaSinirlari(q).document) > sinir.photoMax) {
        out.push({ level: 'error', code: 'PHOTO_MAX', questionId: q.id, number: n });
      }
      onceki.push(q);
    }
  }
  return out;
}
