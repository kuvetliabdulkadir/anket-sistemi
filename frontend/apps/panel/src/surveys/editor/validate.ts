// Yayın öncesi kontrol (tasarım 5.1 "Kontrol et"). Sunucu da aynı kontrolü yapar; son söz sunucuda.
// error = yayını engeller, warning = uyarı (engel değil).
import type { DraftContent, Question, Section } from '@anket/api';
import { isRuleBroken, isRuleIncomplete } from './logicText';
import { allQuestions } from './ops';

export type IssueCode =
  | 'NO_QUESTIONS' | 'SECTION_EMPTY' | 'SECTION_TITLE_EMPTY'
  | 'TEXT_EMPTY' | 'OPTIONS_FEW' | 'OPTION_EMPTY' | 'OPTION_DUPLICATE' | 'YES_NO_COUNT'
  | 'ROWS_EMPTY' | 'FIELDS_EMPTY' | 'SELECT_RANGE' | 'NUMBER_RANGE' | 'DATE_RANGE'
  | 'LOGIC_BROKEN' | 'LOGIC_INCOMPLETE' | 'ANON_CONTACT_FORMAT'
  | 'THRESHOLD_RANGE' | 'REFRESH_LOW' | 'PHOTO_MAX';

export interface Issue {
  level: 'error' | 'warning';
  code: IssueCode;
  questionId?: string;
  sectionId?: string;
  number?: number; // sorunun ekrandaki numarası
}

const CHOICE_TYPES = new Set(['single', 'multi', 'dropdown', 'ranking']);

function questionIssues(q: Question, earlier: Question[], anonymous: boolean): IssueCode[] {
  const out: IssueCode[] = [];
  if (!q.text.trim()) out.push('TEXT_EMPTY');
  if (CHOICE_TYPES.has(q.type)) {
    const opts = q.options ?? [];
    if (opts.length < 2) out.push('OPTIONS_FEW');
    if (opts.some((o) => !o.label.trim())) out.push('OPTION_EMPTY');
    const labels = opts.map((o) => o.label.trim().toLocaleLowerCase('tr')).filter(Boolean);
    if (new Set(labels).size !== labels.length) out.push('OPTION_DUPLICATE');
  }
  if (q.type === 'yes_no') {
    // Alan yok/boş liste: yayında varsayılan yes/no (eski şablon). Dolu listede tam iki seçenek.
    const opts = q.options ?? [];
    if (opts.length && opts.length !== 2) out.push('YES_NO_COUNT');
    if (opts.some((o) => !o.label.trim())) out.push('OPTION_EMPTY');
  }
  if (q.type === 'matrix' && (!(q.rows ?? []).length || (q.rows ?? []).some((r) => !r.label.trim()))) out.push('ROWS_EMPTY');
  if (q.type === 'multi_text' && (!(q.fields ?? []).length || (q.fields ?? []).some((f) => !f.label.trim()))) out.push('FIELDS_EMPTY');
  if (q.type === 'multi' && q.minSelect && q.maxSelect && q.minSelect > q.maxSelect) out.push('SELECT_RANGE');
  if (q.type === 'number' && q.min != null && q.max != null && q.min > q.max) out.push('NUMBER_RANGE');
  if (q.type === 'date' && q.minDate && q.maxDate && q.minDate > q.maxDate) out.push('DATE_RANGE');

  // Mantık kuralı yalnız ÖNCEKİ sorulara bakabilir; bakılan soru/seçenek silinmişse bozuk
  if (q.logic?.rules.some((r) => isRuleBroken(r, earlier))) out.push('LOGIC_BROKEN');
  // Değeri seçilmemiş kural da yayını engeller ama "silinmiş" denmez
  if (q.logic?.rules.some((r) => isRuleIncomplete(r, earlier))) out.push('LOGIC_INCOMPLETE');
  if (anonymous && q.type === 'short_text' && (q.format === 'email' || q.format === 'phone')) out.push('ANON_CONTACT_FORMAT');
  return out;
}

const WARNINGS = new Set<IssueCode>(['ANON_CONTACT_FORMAT', 'SECTION_EMPTY']);

/** Sunucudan gelen sınırlar (eşik alt sınırı Admin ayarından; K3) */
export interface Limits {
  thresholdFloor: number;
  thresholdMax: number;
  /** Ayarlar → Genel: soru başına en çok fotoğraf; yoksa denetlenmez */
  photoMax?: number;
}

export function findIssues(content: Pick<DraftContent, 'sections' | 'settings'>, limits?: Limits): Issue[] {
  const issues: Issue[] = [];
  const sections: Section[] = content.sections;
  if (allQuestions(sections).length === 0) issues.push({ level: 'error', code: 'NO_QUESTIONS' });

  // Ayarlar: eşik alt sınır–üst sınır arasında; anonimde güncelleme aralığı eşikten küçük olamaz (K7)
  const st = content.settings;
  if (st.privacy === 'anonymous' && limits && (st.threshold < limits.thresholdFloor || st.threshold > limits.thresholdMax)) {
    issues.push({ level: 'error', code: 'THRESHOLD_RANGE' });
  }
  if (st.privacy === 'anonymous' && st.refreshEvery < st.threshold) issues.push({ level: 'error', code: 'REFRESH_LOW' });

  const earlier: Question[] = [];
  let n = 0;
  for (const s of sections) {
    if (!s.title.trim()) issues.push({ level: 'error', code: 'SECTION_TITLE_EMPTY', sectionId: s.id });
    if (!s.questions.length && sections.length > 1) issues.push({ level: 'warning', code: 'SECTION_EMPTY', sectionId: s.id });
    for (const q of s.questions) {
      n++;
      for (const code of questionIssues(q, earlier, content.settings.privacy === 'anonymous')) {
        issues.push({ level: WARNINGS.has(code) ? 'warning' : 'error', code, questionId: q.id, number: n });
      }
      // Ayar sonradan düşürüldüyse sınırı aşan fotoğraf sorusu yayınlanmaz (sunucuyla aynı)
      if (q.type === 'photo' && limits?.photoMax !== undefined && Math.max(q.maxItems ?? 3, q.maxDocs ?? 3) > limits.photoMax) {
        issues.push({ level: 'error', code: 'PHOTO_MAX', questionId: q.id, number: n });
      }
      earlier.push(q);
    }
  }
  return issues;
}
