// Koşullu gösterim kurallarını düz Türkçe cümleye çevirir:
// "Bu soru, 3. soruya "Evet" denirse gösterilir."
// Kural geçerli mi kontrolü de burada (validate.ts ve Mantık sekmesi kullanır).
import type { Logic, LogicRule, Question } from '@anket/api';
import type { TFunction } from '@anket/i18n';
import { TYPE_META, logicValues } from './typeMeta';

/** Kural bozuk mu: bakılan soru yok/sonra geliyor, koşul o tipe uymuyor veya seçilen değer silinmiş */
export function isRuleBroken(rule: LogicRule, earlier: Question[]): boolean {
  const ref = earlier.find((q) => q.id === rule.questionId);
  if (!ref) return true;
  if (!TYPE_META[ref.type].logicOps.includes(rule.op)) return true;
  const vals = rule.values ?? [];
  if (rule.op === 'answered') return false;
  if (vals.length === 0) return false; // değer henüz seçilmemiş: bozuk değil, yarım (isRuleIncomplete)
  if (rule.op === 'gt' || rule.op === 'lt') return vals.length !== 1 || Number.isNaN(Number(vals[0]));
  // in / not_in: seçilen değerlerin hepsi hâlâ var olmalı
  const allowed = new Set(logicValues(ref).map((v) => String(v.value)));
  return vals.some((v) => !allowed.has(String(v)));
}

/** Kural yarım mı: soru ve koşul geçerli ama değer seçilmemiş (yeni eklenen kural gibi) */
export function isRuleIncomplete(rule: LogicRule, earlier: Question[]): boolean {
  const ref = earlier.find((q) => q.id === rule.questionId);
  if (!ref || rule.op === 'answered' || !TYPE_META[ref.type].logicOps.includes(rule.op)) return false;
  return (rule.values ?? []).length === 0;
}

/** Tek kuralın cümle parçası: "3. soruya "Evet" denirse" */
export function describeRule(rule: LogicRule, all: Question[], t: TFunction): string {
  const idx = all.findIndex((q) => q.id === rule.questionId);
  if (idx < 0) return t('logic.missingPart');
  const ref = all[idx];
  const n = idx + 1;
  const labels = logicValues(ref);
  const label = (v: string | number) => labels.find((x) => String(x.value) === String(v))?.label ?? String(v);
  const values = (rule.values ?? []).map((v) => `"${label(v)}"`).join(t('logic.or'));
  switch (rule.op) {
    case 'in':
      return t('logic.in', { n, values: values || '…' });
    case 'not_in':
      return t('logic.notIn', { n, values: values || '…' });
    case 'gt':
      return t('logic.gt', { n, value: rule.values?.[0] ?? '…' });
    case 'lt':
      return t('logic.lt', { n, value: rule.values?.[0] ?? '…' });
    case 'answered':
      return t('logic.answered', { n });
  }
}

/** Tüm kural: "Bu soru, 3. soruya "Evet" denirse ve 5. soru cevaplanırsa gösterilir." */
export function describeLogic(logic: Logic | undefined, all: Question[], t: TFunction): string {
  if (!logic?.rules.length) return t('logic.always');
  const parts = logic.rules.map((r) => describeRule(r, all, t));
  return t('logic.sentence', { conditions: parts.join(logic.match === 'all' ? t('logic.and') : t('logic.orJoin')) });
}
