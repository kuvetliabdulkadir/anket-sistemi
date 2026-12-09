// Koşullu gösterim kural kurucusu (tasarım 5.1, sağ panel):
// [Soru ▾] [koşul ▾] [değerler]  +  VE / VEYA  +  altta düz Türkçe sonuç cümlesi.
// Yalnız bu sorudan ÖNCEKİ sorular seçilebilir (döngü olmasın diye).
import { Select } from '../../../components/Select';
import { AlertTriangle, Plus, X } from 'lucide-react';
import type { Logic, LogicRule, Question } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { describeLogic, isRuleBroken, isRuleIncomplete } from '../logicText';
import { TYPE_META, logicValues } from '../typeMeta';

interface Props {
  question: Question;
  all: Question[]; // anketteki tüm sorular, sırayla (numara için)
  readOnly: boolean;
  onChange: (logic: Logic | undefined) => void;
}

/** Koşul bağlanabilecek önceki sorular */
const candidates = (all: Question[], q: Question) => {
  const idx = all.findIndex((x) => x.id === q.id);
  return all.slice(0, Math.max(0, idx)).filter((x) => TYPE_META[x.type].logicOps.length > 0);
};

/** Seçilen soru ve koşul için kuralın başlangıç hali (değer: büyük/küçükse ortadaki puan, "şunlardan biri"nde boş) */
function ruleFor(ref: Question, op: LogicRule['op'] = TYPE_META[ref.type].logicOps[0]): LogicRule {
  if (op === 'answered') return { questionId: ref.id, op };
  if (op === 'gt' || op === 'lt') {
    const vals = logicValues(ref);
    return { questionId: ref.id, op, values: [vals[Math.floor(vals.length / 2)]?.value ?? 0] };
  }
  return { questionId: ref.id, op, values: [] };
}

export function LogicBuilder({ question: q, all, readOnly, onChange }: Props) {
  const { t } = useTranslation('panel');
  const earlier = candidates(all, q);
  const logic = q.logic;
  const rules = logic?.rules ?? [];

  const setRules = (next: LogicRule[]) => onChange(next.length ? { match: logic?.match ?? 'all', rules: next } : undefined);
  const setRule = (i: number, r: LogicRule) => setRules(rules.map((x, k) => (k === i ? r : x)));
  const numberOf = (id: string) => all.findIndex((x) => x.id === id) + 1;

  return (
    <div className="logic">
      {rules.length > 1 && (
        <div className="logic__match">
          <span className="muted small">{t('logic.matchLabel')}</span>
          <div className="seg">
            {(['all', 'any'] as const).map((m) => (
              <button
                key={m}
                type="button"
                className={'seg__btn' + (logic?.match === m ? ' is-active' : '')}
                aria-pressed={logic?.match === m}
                onClick={() => onChange({ match: m, rules })}
              >
                {t(`logic.match.${m}`)}
              </button>
            ))}
          </div>
        </div>
      )}

      {rules.map((r, i) => {
        const ref = earlier.find((x) => x.id === r.questionId);
        const broken = isRuleBroken(r, earlier);
        const incomplete = isRuleIncomplete(r, earlier); // yeni kural: yalnız "değer seçin" ipucu, bozuk sayılmaz
        const values = ref ? logicValues(ref) : [];
        return (
          <div key={i} className={'logic__rule' + (broken ? ' is-broken' : '')}>
            {i > 0 && <span className="logic__join">{t(logic?.match === 'any' ? 'logic.orWord' : 'logic.andWord')}</span>}
            <div className="logic__row">
              {/* Bakılan soru */}
              <Select
                className="ui-input"
                aria-label={t('logic.question')}
                value={ref ? r.questionId : ''}
                onChange={(e) => {
                  const next = earlier.find((x) => x.id === e.target.value);
                  if (next) setRule(i, ruleFor(next));
                }}
              >
                {!ref && <option value="">{t('logic.missingOption')}</option>}
                {earlier.map((x) => (
                  <option key={x.id} value={x.id}>
                    {numberOf(x.id)}. {x.text || t('editor.questionPlaceholder')}
                  </option>
                ))}
              </Select>
              <button type="button" className="icon-btn icon-btn--sm" aria-label={t('logic.remove', { n: i + 1 })} onClick={() => setRules(rules.filter((_, k) => k !== i))}>
                <X size={14} />
              </button>
            </div>

            {ref && (
              <>
                {/* Koşul */}
                <Select
                  className="ui-input"
                  aria-label={t('logic.condition')}
                  value={r.op}
                  onChange={(e) => {
                    const op = e.target.value as LogicRule['op'];
                    // "şunlardan biri" ↔ "hiçbiri" arasında seçilen değerler korunur
                    const sameKind = (op === 'in' || op === 'not_in') && (r.op === 'in' || r.op === 'not_in');
                    setRule(i, sameKind ? { ...r, op } : ruleFor(ref, op));
                  }}
                >
                  {TYPE_META[ref.type].logicOps.map((op) => (
                    <option key={op} value={op}>{t(`logic.op.${op}`)}</option>
                  ))}
                </Select>

                {/* Değerler */}
                {(r.op === 'in' || r.op === 'not_in') && (
                  <div className="logic__chips" role="group" aria-label={t('logic.values')}>
                    {values.map((v) => {
                      const on = (r.values ?? []).map(String).includes(String(v.value));
                      return (
                        <button
                          key={String(v.value)}
                          type="button"
                          className={'chip' + (on ? ' is-on' : '')}
                          aria-pressed={on}
                          onClick={() =>
                            setRule(i, {
                              ...r,
                              values: on ? (r.values ?? []).filter((x) => String(x) !== String(v.value)) : [...(r.values ?? []), v.value],
                            })
                          }
                        >
                          {v.label || '—'}
                        </button>
                      );
                    })}
                  </div>
                )}
                {(r.op === 'gt' || r.op === 'lt') &&
                  (values.length ? (
                    <Select
                      className="ui-input"
                      aria-label={t('logic.value')}
                      value={String(r.values?.[0] ?? '')}
                      onChange={(e) => setRule(i, { ...r, values: [Number(e.target.value)] })}
                    >
                      {values.map((v) => <option key={String(v.value)} value={String(v.value)}>{v.label}</option>)}
                    </Select>
                  ) : (
                    <input
                      type="number"
                      className="ui-input"
                      aria-label={t('logic.value')}
                      value={String(r.values?.[0] ?? '')}
                      onChange={(e) => setRule(i, { ...r, values: e.target.value === '' ? [] : [Number(e.target.value)] })}
                    />
                  ))}
              </>
            )}
            {(broken || incomplete) && (
              <p className="logic__warn"><AlertTriangle size={14} aria-hidden="true" />{t(incomplete ? 'logic.incomplete' : ref ? 'logic.changed' : 'logic.missing')}</p>
            )}
          </div>
        );
      })}

      {!readOnly && (
        earlier.length ? (
          <button type="button" className="link-btn" onClick={() => setRules([...rules, ruleFor(earlier[earlier.length - 1])])}>
            <Plus size={14} />{t('logic.add')}
          </button>
        ) : (
          <p className="muted small">{t('logic.noEarlier')}</p>
        )
      )}

      <p className="logic__sentence">{describeLogic(logic, all, t)}</p>
    </div>
  );
}
