// Soru tipi kaydı (tasarım 11.3). Her tip: bileşen + "cevaplandı mı" + kurallar + otomatik geçiş + süre.
// YENİ TİP EKLEMEK: bileşeni inputs/ altına yaz, buraya bir satır ekle, api/types.ts'teki listeye ekle.
import type { AnswerValue, Question, QuestionType } from '@anket/api';
import { Dropdown, MultiChoice, SingleChoice, YesNo } from './inputs/Choice';
import { Photo } from './inputs/Photo';
import { fileLimits } from './fileLimits';
import { Matrix } from './inputs/Matrix';
import { Ranking } from './inputs/Ranking';
import { Nps, Scale5, SemanticDiff, Stars } from './inputs/Scale';
import { RepeatList } from './inputs/RepeatList';
import { DateField, dateBounds } from './inputs/DateField';
import { LongText, MultiText, NumberField, ShortText } from './inputs/Text';
import { OTHER, type QuestionTypeDef, type ValidationError } from './types';

/* --- Ortak yardımcılar --- */
const isNum = (v: AnswerValue) => typeof v === 'number';
const isStr = (v: AnswerValue) => typeof v === 'string' && v.trim() !== '';
const isObj = (v: AnswerValue): v is Record<string, string | number> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

/** "Diğer" seçiliyse metni dolu olmalı */
const otherRule = (selected: boolean, other: string): ValidationError | null =>
  selected && !other.trim() ? { key: 'question.otherRequired' } : null;

export const REGISTRY: Record<QuestionType, QuestionTypeDef> = {
  single: {
    Component: SingleChoice,
    isAnswered: (_q, v) => isStr(v),
    validate: (_q, v, other) => otherRule(v === OTHER, other),
    // "Diğer" seçilince geçilmez: metin yazılması gerekir
    autoAdvance: (_q, v) => v !== OTHER,
    seconds: 8,
  },
  multi: {
    Component: MultiChoice,
    isAnswered: (_q, v) => Array.isArray(v) && v.length > 0,
    validate: (q, v, other) => {
      const list = Array.isArray(v) ? v : [];
      if (list.length && q.minSelect && list.length < q.minSelect) return { key: 'question.minSelectError', values: { count: q.minSelect } };
      if (q.maxSelect && list.length > q.maxSelect) return { key: 'question.maxSelectError', values: { count: q.maxSelect } };
      return otherRule(list.includes(OTHER), other);
    },
    autoAdvance: () => false,
    seconds: 12,
  },
  dropdown: { Component: Dropdown, isAnswered: (_q, v) => isStr(v), autoAdvance: () => true, seconds: 8 },
  yes_no: { Component: YesNo, isAnswered: (_q, v) => isStr(v), autoAdvance: () => true, seconds: 5 },
  scale5: { Component: Scale5, isAnswered: (_q, v) => isNum(v), autoAdvance: () => true, seconds: 6 },
  star: { Component: Stars, isAnswered: (_q, v) => isNum(v), autoAdvance: () => true, seconds: 5 },
  nps: { Component: Nps, isAnswered: (_q, v) => isNum(v), autoAdvance: () => true, seconds: 6 },
  semantic_diff: { Component: SemanticDiff, isAnswered: (_q, v) => isNum(v), autoAdvance: () => true, seconds: 6 },
  matrix: {
    Component: Matrix,
    // Zorunlu matriste tüm satırlar cevaplanmalı
    isAnswered: (q, v) => isObj(v) && (q.rows ?? []).every((r) => v[r.id] != null),
    autoAdvance: (q, v) => isObj(v) && (q.rows ?? []).every((r) => v[r.id] != null),
    seconds: 15,
  },
  ranking: { Component: Ranking, validate: (_, v) => Array.isArray(v) && new Set(v).size !== v.length ? { key: 'question.invalidAnswer' } : null, isAnswered: (_q, v) => Array.isArray(v) && v.length > 0, autoAdvance: () => false, seconds: 20 },
  short_text: {
    Component: ShortText,
    isAnswered: (_q, v) => isStr(v),
    validate: (q, v) => (q.maxLength && typeof v === 'string' && v.length > q.maxLength ? { key: 'question.textTooLong', values: { max: q.maxLength } } : null),
    autoAdvance: () => false,
    seconds: 15,
  },
  long_text: { Component: LongText, validate: (q,v) => q.maxLength && typeof v === 'string' && v.length > q.maxLength ? { key: 'question.textTooLong', values: { max: q.maxLength } } : null, isAnswered: (_q, v) => isStr(v), autoAdvance: () => false, seconds: 45 },
  repeat_list: {
    Component: RepeatList,
    // Cevap = dolu maddeler dizisi; en az bir madde varsa cevaplanmış sayılır
    isAnswered: (_q, v) => Array.isArray(v) && v.length > 0,
    validate: (q, v) => {
      const n = Array.isArray(v) ? v.length : 0;
      if (n === 0) return null; // boş + isteğe bağlı: sorun yok (zorunluluk ortak kontrolde)
      if (q.minItems && n < q.minItems) return { key: 'question.listMinError', values: { count: q.minItems } };
      if (q.maxItems && n > q.maxItems) return { key: 'question.listMaxError', values: { count: q.maxItems } };
      return null;
    },
    autoAdvance: () => false,
    seconds: 30,
  },
  photo: {
    Component: Photo,
    isAnswered: (_,v)=>Array.isArray(v) && v.length > 0,
    // Toplam sınır (fotoğraf + belge); tür başına sınırı ekleme düğmeleri ve sunucu uygular
    validate: (q,v)=>{ const l = fileLimits(q); const n = l.photo + l.document; return Array.isArray(v) && v.length > n ? {key:'question.listMaxError',values:{count:n}} : null; },
    autoAdvance: ()=>false,
    seconds: 30,
  },
  multi_text: {
    Component: MultiText,
    isAnswered: (q, v) => isObj(v) && (q.fields ?? []).filter((f) => f.required).every((f) => isStr(v[f.id] as string)) && Object.values(v).some(isStr),
    validate: (q, v) => {
      if (!isObj(v) || Object.entries(v).some(([key, value]) => typeof value !== 'string' || !q.fields?.some((field) => field.id === key))) return { key: 'question.invalidAnswer' };
      return Object.values(v).some(isStr) && q.fields?.some((field) => field.required && !isStr(v[field.id])) ? { key: 'question.requiredError' } : null;
    },
    autoAdvance: () => false,
    seconds: 30,
  },
  number: {
    Component: NumberField,
    isAnswered: (_q, v) => isStr(v as string) || isNum(v),
    validate: (q, v) => {
      if (v == null || v === '') return null;
      const n = Number(String(v).replace(',', '.'));
      if (!/^-?\d+(?:[.,]\d{0,2})?$/.test(String(v).trim()) || !Number.isFinite(n) || Math.abs(n) >= 10000 || (!q.decimals && !Number.isInteger(n))) return { key: 'question.numberInvalid' };
      if ((q.min != null && n < q.min) || (q.max != null && n > q.max)) return { key: 'question.numberRange', values: { min: q.min ?? '', max: q.max ?? '' } };
      return null;
    },
    autoAdvance: () => false,
    seconds: 8,
  },
  date: {
    Component: DateField,
    isAnswered: (_q, v) => isStr(v),
    validate: (q, v) => {
      if (typeof v !== 'string' || !v) return null;
      // Soru kendi sınırını vermezse 1900–2100 varsayılanı; "Tarih sınırı" seçiliyse bugün de sınırdır.
      const { min, max } = dateBounds(q);
      if (v < min || v > max) return { key: 'question.dateRange' };
      return null;
    },
    autoAdvance: () => false,
    seconds: 10,
  },
};

/** Tip tanımını getirir; bilinmeyen tipte undefined (ekran gönderimi engeller) */
export function getTypeDef(type: string): QuestionTypeDef | undefined {
  return (REGISTRY as Record<string, QuestionTypeDef>)[type];
}

/** Bir sorunun hatasını bulur: önce zorunluluk, sonra tipe özel kurallar */
export function validateQuestion(q: Question, v: AnswerValue, other: string): ValidationError | null {
  const def = getTypeDef(q.type);
  if (!def) return { key: 'question.unknownType' };
  const answered = def.isAnswered(q, v, other);
  if (q.required && !answered) return { key: 'question.requiredError' };
  if (!answered && v == null) return null; // isteğe bağlı ve boş: sorun yok
  return def.validate?.(q, v, other) ?? null;
}
