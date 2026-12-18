// Doldurma gönderiminin sunucu tarafı doğrulaması (P1): zorunlu soru, koşullu görünürlük ve
// soru tipine özel kurallar (seçim sınırı, Diğer metni, sayı/tarih aralığı, matris satırları).
//
// Kurallar `frontend/packages/survey-renderer/src/logic.ts` ve `registry.ts` ile birebir uyumludur:
//   - Koşullu mantıkta GİZLİ kalan soru zorunlu sayılmaz VE gönderilen cevabı elenir (sızma önlemi).
//   - Gizli bir soruya bağlı alt sorular değerlendirilirken gizli sorunun cevabı yok (null) sayılır.
//   - Yayın belgesi (`versions.definition`) soru listesi içermiyorsa doğrulama boş geçer.
import { DIGER } from './answer-rows.js';
import { dosyaSinirlari } from '../../settings/photo-policy.js';

const TARIH_EN_AZ = '1900-01-01';
const TARIH_EN_COK = '2100-12-31';
const TARIH_BICIMI = /^\d{4}-\d{2}-\d{2}$/;

/** İstanbul'a göre bugün ± gün ('YYYY-AA-GG'). Hareketli sınırda 1 gün pay: katılımcının saat dilimi farklı olabilir. */
const istanbulGunu = (fark: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date(Date.now() + fark * 86_400_000));

export interface MantikKurali {
  questionId: string;
  op: 'answered' | 'in' | 'not_in' | 'gt' | 'lt' | string;
  values?: (string | number)[];
}

export interface BelgeSorusu {
  id: string;
  type: string;
  required?: boolean;
  allowOther?: boolean;
  options?: { id: string }[];
  rows?: { id: string }[];
  fields?: { id: string; required?: boolean }[];
  minSelect?: number;
  maxSelect?: number;
  maxLength?: number;
  minItems?: number;
  maxItems?: number;
  maxDocs?: number;
  accept?: unknown;
  min?: number;
  max?: number;
  points?: number;
  valueLabels?: string[];
  decimals?: boolean;
  minDate?: string;
  maxDate?: string;
  dateLimit?: 'past' | 'future' | string;
  logic?: { match?: 'all' | 'any' | string; rules?: MantikKurali[] };
}

export interface DogrulamaSonucu {
  /** Hatalı sorular: soru kimliği → 'REQUIRED' | 'INVALID' | 'OTHER_REQUIRED' */
  hatalar: Record<string, string>;
  /** Gizli soruların cevapları ayıklanmış kopya (yalnız görünür + belge dışı anahtarlar kalır). */
  gorunurCevaplar: Record<string, unknown>;
}

const isNum = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string =>
  typeof v === 'string' && v.trim() !== '';
const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

function kuralUyarMi(kural: MantikKurali, cevap: unknown): boolean {
  const vals = kural.values ?? [];
  const liste = Array.isArray(cevap)
    ? cevap
    : cevap === null || cevap === undefined
      ? []
      : [cevap];
  switch (kural.op) {
    case 'answered':
      return liste.some((x) => x !== '' && x !== null && x !== undefined);
    case 'in':
      return liste.some((x) => vals.includes(x as string | number));
    case 'not_in':
      return !liste.some((x) => vals.includes(x as string | number));
    case 'gt':
      return isNum(cevap) && cevap > Number(vals[0]);
    case 'lt':
      return isNum(cevap) && cevap < Number(vals[0]);
    default:
      return true;
  }
}

/** Soru şu anki görünür cevaplara göre görünür mü (`logic.ts` ile aynı). */
export function soruGorunurMu(
  q: BelgeSorusu,
  cevaplar: Record<string, unknown>,
): boolean {
  const rules = q.logic?.rules;
  if (!Array.isArray(rules) || rules.length === 0) return true;
  const sonuclar = rules.map((r) => kuralUyarMi(r, cevaplar[r.questionId] ?? null));
  return q.logic?.match === 'all'
    ? sonuclar.every(Boolean)
    : sonuclar.some(Boolean);
}

function gecerliSecenek(q: BelgeSorusu, val: unknown): boolean {
  if (!isStr(val)) return false;
  if (q.type === 'yes_no' && (!q.options || q.options.length === 0)) {
    return val === 'yes' || val === 'no';
  }
  if (!q.options || q.options.length === 0) return true;
  if (val === DIGER) return q.allowOther === true;
  return q.options.some((o) => o.id === val);
}

function gecerliTarih(v: string): boolean {
  if (!TARIH_BICIMI.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m! - 1 &&
    dt.getUTCDate() === d
  );
}

function cevaplandiMi(q: BelgeSorusu, v: unknown): boolean {
  switch (q.type) {
    case 'single':
    case 'dropdown':
    case 'yes_no':
      return isStr(v);
    case 'multi':
      return Array.isArray(v) && v.length > 0;
    case 'scale5':
    case 'star':
    case 'nps':
    case 'semantic_diff':
      return isNum(v);
    case 'matrix':
      return (
        isObj(v) &&
        (q.rows ?? []).length > 0 &&
        (q.rows ?? []).every((r) => isNum(v[r.id]))
      );
    case 'photo':
    case 'ranking':
      return Array.isArray(v) && v.length > 0;
    case 'short_text':
    case 'long_text':
      return isStr(v);
    case 'repeat_list':
      return Array.isArray(v) && v.some(isStr);
    case 'multi_text':
      return (
        isObj(v) &&
        (q.fields ?? [])
          .filter((f) => f.required)
          .every((f) => isStr(v[f.id])) &&
        Object.values(v).some(isStr)
      );
    case 'number':
      return isNum(v) || isStr(v);
    case 'date':
      return isStr(v);
    default:
      return v !== null && v !== undefined && v !== '';
  }
}

function tipDogrula(
  q: BelgeSorusu,
  v: unknown,
  digerMetin: string,
): string | null {
  switch (q.type) {
    case 'single':
      if (!gecerliSecenek(q, v)) return 'INVALID';
      if (v === DIGER && !digerMetin.trim()) return 'OTHER_REQUIRED';
      return null;
    case 'dropdown':
    case 'yes_no':
      return gecerliSecenek(q, v) ? null : 'INVALID';
    case 'multi': {
      if (!Array.isArray(v)) return 'INVALID';
      const benzersiz = [...new Set(v)];
      if (benzersiz.some((x) => !gecerliSecenek(q, x))) return 'INVALID';
      if (q.minSelect && benzersiz.length < q.minSelect) return 'INVALID';
      if (q.maxSelect && benzersiz.length > q.maxSelect) return 'INVALID';
      if (benzersiz.includes(DIGER) && !digerMetin.trim()) {
        return 'OTHER_REQUIRED';
      }
      return null;
    }
    case 'scale5':
    case 'star':
    case 'nps':
    case 'semantic_diff': {
      const max = q.type === 'nps' ? 10 : q.type === 'semantic_diff' ? q.points ?? 5 : 5;
      return isNum(v) && Number.isInteger(v) && v >= (q.type === 'nps' ? 0 : 1) && v <= max ? null : 'INVALID';
    }
    case 'matrix': {
      if (!isObj(v)) return 'INVALID';
      const satirlari = q.rows ?? [];
      if (q.required && !satirlari.every((r) => isNum(v[r.id]))) {
        return 'REQUIRED';
      }
      for (const [key, val] of Object.entries(v)) {
        if (!satirlari.some((row) => row.id === key)) return 'INVALID';
        if (val != null && (!isNum(val) || !Number.isInteger(val) || val < 1 || val > (q.valueLabels?.length ?? 5))) return 'INVALID';
      }
      return null;
    }
    case 'photo':
      // Toplam: fotoğraf + belge sınırı; tür başına sınır gönderim kaydında (bağlarken) denetlenir
      return Array.isArray(v) && v.length <= dosyaSinirlari(q).photo + dosyaSinirlari(q).document
        && new Set(v).size === v.length
        && v.every(id => typeof id === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id))
        ? null : 'INVALID';
    case 'ranking': {
      if (!Array.isArray(v) || new Set(v).size !== v.length) return 'INVALID';
      if (q.options && q.options.length > 0) {
        const izinli = new Set(q.options.map((o) => o.id));
        if (v.some((x) => typeof x !== 'string' || !izinli.has(x))) {
          return 'INVALID';
        }
      }
      return null;
    }
    case 'short_text':
    case 'long_text':
      if (typeof v !== 'string') return 'INVALID';
      if (q.maxLength && v.length > q.maxLength) return 'INVALID';
      return null;
    case 'repeat_list': {
      if (!Array.isArray(v)) return 'INVALID';
      const dolu = v.filter(isStr);
      if (dolu.length === 0) return null;
      if (q.minItems && dolu.length < q.minItems) return 'INVALID';
      if (q.maxItems && dolu.length > q.maxItems) return 'INVALID';
      return null;
    }
    case 'multi_text':
      if (!isObj(v)) return 'INVALID';
      if (Object.entries(v).some(([key, value]) => typeof value !== 'string' || !q.fields?.some((field) => field.id === key))) return 'INVALID';
      if (Object.values(v).some(isStr) && q.fields?.some((field) => field.required && !isStr(v[field.id]))) return 'REQUIRED';
      return null;
    case 'number': {
      if (v === null || v === undefined || v === '') return null;
      const n =
        typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
      if ((!isNum(v) && !isStr(v)) || !/^-?\d+(?:[.,]\d{0,2})?$/.test(String(v).trim()) || !Number.isFinite(n) || Math.abs(n) >= 10000) return 'INVALID';
      if (!q.decimals && !Number.isInteger(n)) return 'INVALID';
      if (q.min != null && n < q.min) return 'INVALID';
      if (q.max != null && n > q.max) return 'INVALID';
      return null;
    }
    case 'date': {
      if (typeof v !== 'string') return 'INVALID';
      if (!gecerliTarih(v)) return 'INVALID';
      const min = q.minDate ?? TARIH_EN_AZ;
      const max = q.maxDate ?? TARIH_EN_COK;
      if (v < min || v > max) return 'INVALID';
      // Hareketli sınır: past = gelecek tarih olmaz (doğum tarihi), future = geçmiş tarih olmaz (randevu)
      if (q.dateLimit === 'past' && v > istanbulGunu(1)) return 'INVALID';
      if (q.dateLimit === 'future' && v < istanbulGunu(-1)) return 'INVALID';
      return null;
    }
    default:
      return null;
  }
}

/** Belgedeki tüm soruları bölüm sırasıyla düzleştirir. */
function belgeSorulari(definition: Record<string, unknown> | null): BelgeSorusu[] {
  if (!definition || !Array.isArray(definition.sections)) return [];
  const out: BelgeSorusu[] = [];
  for (const bolum of definition.sections) {
    const qs = (bolum as { questions?: unknown })?.questions;
    if (!Array.isArray(qs)) continue;
    for (const q of qs) {
      if (q && typeof q === 'object' && typeof (q as { id?: unknown }).id === 'string') {
        out.push(q as BelgeSorusu);
      }
    }
  }
  return out;
}

/**
 * Gönderim gövdesini yayın belgesine göre doğrular ve gizli soruların cevaplarını eler.
 */
export function gonderimiDogrula(
  definition: Record<string, unknown> | null,
  answers: Record<string, unknown>,
  other: Record<string, string>,
): DogrulamaSonucu {
  const sorular = belgeSorulari(definition);
  const gorunurCevaplar: Record<string, unknown> = { ...answers };
  const hatalar: Record<string, string> = {};
  if (sorular.length === 0) return { hatalar, gorunurCevaplar };

  for (const q of sorular) {
    // Daha önceki gizli sorular gorunurCevaplar'dan çıkarıldığı için zincir mantık güvenlidir.
    if (!soruGorunurMu(q, gorunurCevaplar)) {
      delete gorunurCevaplar[q.id];
      continue;
    }

    const v = gorunurCevaplar[q.id];
    const digerMetin = typeof other[q.id] === 'string' ? other[q.id]! : '';
    const cevapli = cevaplandiMi(q, v);

    if (q.required && !cevapli) {
      hatalar[q.id] = 'REQUIRED';
      continue;
    }
    // İsteğe bağlı ve boş: sorun yok
    if (
      !cevapli &&
      (v === null ||
        v === undefined ||
        v === '' ||
        (Array.isArray(v) && v.length === 0))
    ) {
      continue;
    }

    const hata = tipDogrula(q, v, digerMetin);
    if (hata) hatalar[q.id] = hata;
    else if (q.type === 'number') gorunurCevaplar[q.id] = Number(String(v).replace(',', '.'));
  }

  return { hatalar, gorunurCevaplar };
}

