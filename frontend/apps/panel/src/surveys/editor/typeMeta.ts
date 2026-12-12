// Soru tiplerinin EDİTÖR tarafı kaydı (tasarım 11.3): ikon, palet grubu, varsayılan içerik,
// sağ paneldeki ayar blokları ve uyumlu tipler. Doldurma bileşeni ve doğrulama survey-renderer'da.
// Bu kayıt panelde durur; doldurma uygulamasının paketini büyütmesin diye oraya konmadı.
// YENİ TİP: buraya bir satır + survey-renderer kaydına bir satır + api/types.ts listesine ekle.
import type { TFunction } from '@anket/i18n';
import {
  AlignLeft, ArrowLeftRight, CalendarDays, ChevronsUpDown, CircleDot, Gauge, Grid3x3, Hash, List, ListOrdered,
  Rows3, SlidersHorizontal, SquareCheck, Star, ToggleLeft, Type, type LucideIcon,
} from 'lucide-react';
import type { LogicRule, Question, QuestionType } from '@anket/api';

export type PaletteGroup = 'choice' | 'scale' | 'table' | 'text' | 'other';

/** Sağ paneldeki ayar blokları (SettingsPanel her bloğu bir kez çizer) */
export type SettingBlock =
  | 'options' | 'other' | 'shuffle' | 'selectRange' | 'yesNoLabels'
  | 'scaleLabels' | 'valueLabels' | 'reverse' | 'npsNote' | 'points'
  | 'rows' | 'columns' | 'rankTop' | 'maxLength' | 'format' | 'fields'
  | 'listRange' | 'numberRange' | 'dateRange';

/** Koşullu gösterimde kullanılabilen koşullar (tasarım 11.3 "mantık operatörleri") */
export type LogicOp = LogicRule['op'];

export interface TypeMeta {
  icon: LucideIcon;
  group: PaletteGroup;
  /** Kartta seçenekler yerinde mi düzenlenir, yoksa yalnız canlı görünüm mü */
  card: 'options' | 'preview';
  settings: SettingBlock[];
  /** Veri kaybı olmadan dönüşebileceği tipler */
  compatible: QuestionType[];
  /** Bu soruya bakan kurallarda hangi koşullar seçilebilir (boşsa bu soruya kural bağlanamaz) */
  logicOps: LogicOp[];
  /** Yeni eklenince gelen içerik (metin ve kimlik dışında) */
  defaults: (t: TFunction) => Partial<Question>;
}

export const uid = (p: string) => `${p}-${crypto.randomUUID().slice(0, 8)}`;

const optionList = (t: TFunction, n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: uid('o'), label: t('editor.defaults.option', { n: i + 1 }) }));
const agreeLabels = (t: TFunction) => (t('editor.defaults.agree', { returnObjects: true }) as string[]).slice();
const rateLabels = (t: TFunction) => (t('editor.defaults.rate', { returnObjects: true }) as string[]).slice();

const CHOICE: QuestionType[] = ['single', 'multi', 'dropdown'];

export const TYPE_META: Record<QuestionType, TypeMeta> = {
  single: {
    icon: CircleDot, group: 'choice', card: 'options', settings: ['options', 'other', 'shuffle'],
    logicOps: ['in', 'not_in', 'answered'],
    compatible: CHOICE, defaults: (t) => ({ options: optionList(t, 3) }),
  },
  multi: {
    icon: SquareCheck, group: 'choice', card: 'options', settings: ['options', 'other', 'shuffle', 'selectRange'],
    logicOps: ['in', 'not_in', 'answered'],
    compatible: CHOICE, defaults: (t) => ({ options: optionList(t, 3) }),
  },
  dropdown: {
    icon: ChevronsUpDown, group: 'choice', card: 'options', settings: ['options', 'shuffle'],
    logicOps: ['in', 'not_in', 'answered'],
    compatible: CHOICE, defaults: (t) => ({ options: optionList(t, 3) }),
  },
  yes_no: {
    icon: ToggleLeft, group: 'choice', card: 'preview', settings: ['yesNoLabels'], logicOps: ['in', 'answered'], compatible: [],
    defaults: (t) => ({ options: [{ id: 'yes', label: t('editor.defaults.yes') }, { id: 'no', label: t('editor.defaults.no') }] }),
  },
  scale5: {
    icon: SlidersHorizontal, group: 'scale', card: 'preview', settings: ['scaleLabels', 'valueLabels', 'reverse'],
    logicOps: ['in', 'gt', 'lt', 'answered'],
    compatible: ['star'],
    defaults: (t) => {
      const l = agreeLabels(t);
      return { scaleLabels: { left: l[0], right: l[4] }, valueLabels: l };
    },
  },
  star: {
    icon: Star, group: 'scale', card: 'preview', settings: ['valueLabels'], logicOps: ['in', 'gt', 'lt', 'answered'], compatible: ['scale5'],
    defaults: (t) => ({ valueLabels: rateLabels(t) }),
  },
  nps: {
    icon: Gauge, group: 'scale', card: 'preview', settings: ['scaleLabels', 'npsNote'], logicOps: ['gt', 'lt', 'in', 'answered'], compatible: [],
    defaults: (t) => ({ scaleLabels: { left: t('editor.defaults.npsLeft'), right: t('editor.defaults.npsRight') } }),
  },
  semantic_diff: {
    icon: ArrowLeftRight, group: 'scale', card: 'preview', settings: ['scaleLabels', 'points'], logicOps: ['in', 'gt', 'lt', 'answered'], compatible: [],
    defaults: (t) => ({ points: 5, scaleLabels: { left: t('editor.defaults.semLeft'), right: t('editor.defaults.semRight') } }),
  },
  matrix: {
    icon: Grid3x3, group: 'table', card: 'preview', settings: ['rows', 'columns', 'shuffle'], logicOps: ['answered'], compatible: [],
    defaults: (t) => ({
      rows: [1, 2, 3].map((n) => ({ id: uid('r'), label: t('editor.defaults.row', { n }) })),
      valueLabels: agreeLabels(t),
    }),
  },
  ranking: {
    icon: ListOrdered, group: 'table', card: 'options', settings: ['options', 'rankTop'], logicOps: ['answered'], compatible: [],
    defaults: (t) => ({ options: optionList(t, 4) }),
  },
  short_text: {
    icon: Type, group: 'text', card: 'preview', settings: ['maxLength', 'format'], logicOps: ['answered'], compatible: ['long_text'],
    defaults: () => ({ maxLength: 100, format: 'free' }),
  },
  long_text: {
    icon: AlignLeft, group: 'text', card: 'preview', settings: ['maxLength'], logicOps: ['answered'], compatible: ['short_text'],
    defaults: () => ({ maxLength: 1000 }),
  },
  multi_text: {
    icon: Rows3, group: 'text', card: 'preview', settings: ['fields'], logicOps: ['answered'], compatible: [],
    defaults: (t) => ({ fields: [1, 2].map((n) => ({ id: uid('f'), label: t('editor.defaults.field', { n }), required: false })) }),
  },
  photo: {
    icon: List, group: 'text', card: 'preview', settings: ['listRange'], logicOps: ['answered'], compatible: [],
    defaults: () => ({ maxItems: 3 }),
  },
  repeat_list: {
    icon: List, group: 'text', card: 'preview', settings: ['listRange', 'maxLength'], logicOps: ['answered'], compatible: [],
    defaults: () => ({ minItems: 1, maxItems: 5, maxLength: 200 }),
  },
  number: {
    icon: Hash, group: 'other', card: 'preview', settings: ['numberRange'], logicOps: ['gt', 'lt', 'answered'], compatible: [],
    defaults: () => ({ decimals: false }),
  },
  date: {
    icon: CalendarDays, group: 'other', card: 'preview', settings: ['dateRange'], logicOps: ['answered'], compatible: [],
    defaults: () => ({}),
  },
};

export const PALETTE_GROUPS: PaletteGroup[] = ['choice', 'scale', 'table', 'text', 'other'];

/** Palette sırası: kayıttaki sıra */
export const TYPES = Object.keys(TYPE_META) as QuestionType[];

/** Yeni soru (boş metinli) */
export function newQuestion(type: QuestionType, t: TFunction): Question {
  return { id: uid('q'), type, text: '', required: true, ...TYPE_META[type].defaults(t) };
}

/** Tip değişikliği: uyumluysa ayarlar korunur, değilse yeni tipin varsayılanları gelir */
export function changeType(q: Question, type: QuestionType, t: TFunction): Question {
  if (TYPE_META[q.type].compatible.includes(type)) {
    const next: Question = { ...q, type };
    if (type === 'dropdown') delete next.allowOther; // açılır listede "Diğer" yok
    if (type !== 'multi') { delete next.minSelect; delete next.maxSelect; }
    if (type === 'star') next.valueLabels = rateLabels(t);
    if (type === 'scale5') next.valueLabels = agreeLabels(t);
    return next;
  }
  // Uyumsuz: ortak alanlar (metin, açıklama, zorunluluk, etiket, mantık) kalır
  const { id, text, description, required, reportTag, logic } = q;
  return { id, text, description, required, reportTag, logic, type, ...TYPE_META[type].defaults(t) };
}

/** Seçeneksiz Evet/Hayır (eski şablon tohumu) için yayın ve doldurmanın kullandığı varsayılan (survey-publish.ts) */
const YES_NO_FALLBACK = [{ id: 'yes', label: 'Evet' }, { id: 'no', label: 'Hayır' }];

/** Sorunun seçenekleri; seçeneksiz Evet/Hayır'da varsayılan yes/no */
export function choiceOptions(q: Question): { id: string; label: string }[] {
  if (q.type === 'yes_no' && !q.options?.length) return YES_NO_FALLBACK;
  return q.options ?? [];
}

/** Kuralda seçilebilecek değerler (seçenekler veya ölçek puanları); sayı sorusunda boş */
export function logicValues(q: Question): { value: string | number; label: string }[] {
  if (q.type === 'yes_no' || (q.options && ['single', 'multi', 'dropdown'].includes(q.type))) {
    return choiceOptions(q).map((o) => ({ value: o.id, label: o.label }));
  }
  const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const scale = (nums: number[]) => nums.map((n, i) => ({ value: n, label: q.valueLabels?.[i] ? `${n} · ${q.valueLabels[i]}` : String(n) }));
  if (q.type === 'scale5' || q.type === 'star') return scale(range(1, 5));
  if (q.type === 'semantic_diff') return scale(range(1, q.points ?? 5));
  if (q.type === 'nps') return range(0, 10).map((n) => ({ value: n, label: String(n) }));
  return [];
}

/** Kopya: yeni kimlik (seçenek kimlikleri soru içinde kalır, değişmesi gerekmez) */
export function cloneQuestion(q: Question): Question {
  return { ...structuredClone(q), id: uid('q') };
}
