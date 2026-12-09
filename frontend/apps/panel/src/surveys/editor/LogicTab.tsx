// Mantık sekmesi (tasarım 5.3): tüm koşullu kuralların tablosu + basit akış görünümü.
// Kurallar burada düzenlenmez; "Düzenle" soruyu Düzenle sekmesinde seçer (kural kurucu sağ panelde).
import { useState } from 'react';
import { AlertTriangle, CheckCircle2, GitBranch } from 'lucide-react';
import type { Section } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, EmptyState } from '@anket/ui';
import { describeLogic, isRuleBroken, isRuleIncomplete } from './logicText';
import { allQuestions } from './ops';

export function LogicTab({ sections, onEdit }: { sections: Section[]; onEdit: (questionId: string) => void }) {
  const { t } = useTranslation('panel');
  const [view, setView] = useState<'rules' | 'flow'>('rules');
  const all = allQuestions(sections);
  const withRules = all.filter((q) => q.logic?.rules.length);

  return (
    <div className="logic-tab">
      <div className="logic-tab__head">
        <div>
          <h2 className="logic-tab__title">{t('logicTab.title')}</h2>
          <p className="muted">{t('logicTab.subtitle')}</p>
        </div>
        <div className="seg" role="tablist">
          {(['rules', 'flow'] as const).map((v) => (
            <button key={v} type="button" role="tab" aria-selected={view === v} className={'seg__btn' + (view === v ? ' is-active' : '')} onClick={() => setView(v)}>
              {t(`logicTab.view.${v}`)}
            </button>
          ))}
        </div>
      </div>

      {view === 'rules' ? (
        withRules.length === 0 ? (
          <EmptyState icon={GitBranch} title={t('logicTab.emptyTitle')} text={t('logicTab.emptyText')} />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{t('logicTab.colTarget')}</th>
                  <th>{t('logicTab.colCondition')}</th>
                  <th>{t('logicTab.colStatus')}</th>
                  <th><span className="sr-only">{t('logicTab.colEdit')}</span></th>
                </tr>
              </thead>
              <tbody>
                {withRules.map((q) => {
                  const n = all.indexOf(q) + 1;
                  const earlier = all.slice(0, n - 1);
                  const broken = q.logic!.rules.some((r) => isRuleBroken(r, earlier));
                  const incomplete = !broken && q.logic!.rules.some((r) => isRuleIncomplete(r, earlier)); // değer henüz seçilmemiş
                  return (
                    <tr key={q.id}>
                      <td><strong>{n}.</strong> {q.text || t('editor.questionPlaceholder')}</td>
                      <td>{describeLogic(q.logic, all, t)}</td>
                      <td>
                        {broken || incomplete ? (
                          <span className="status-inline is-warn"><AlertTriangle size={14} aria-hidden="true" />{t(broken ? 'logicTab.broken' : 'logicTab.incomplete')}</span>
                        ) : (
                          <span className="status-inline is-ok"><CheckCircle2 size={14} aria-hidden="true" />{t('logicTab.valid')}</span>
                        )}
                      </td>
                      <td className="table__actions">
                        <Button variant="ghost" size="sm" onClick={() => onEdit(q.id)}>{t('logicTab.edit')}</Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      ) : (
        // Akış: sorular sırayla; kurallı olanlar girintili, altında koşul cümlesi
        <ol className="flow">
          {sections.map((s) => (
            <li key={s.id} className="flow__section">
              <span className="flow__section-title">{s.title || t('editor.sectionPlaceholder')}</span>
              <ol>
                {s.questions.map((q) => {
                  const n = all.indexOf(q) + 1;
                  const ruled = !!q.logic?.rules.length;
                  return (
                    <li key={q.id} className={'flow__q' + (ruled ? ' is-ruled' : '')}>
                      <button type="button" className="flow__btn" onClick={() => onEdit(q.id)}>
                        {ruled && <GitBranch size={14} className="flow__icon" aria-hidden="true" />}
                        <span><strong>{n}.</strong> {q.text || t('editor.questionPlaceholder')}</span>
                      </button>
                      {ruled && <span className="flow__cond">{describeLogic(q.logic, all, t)}</span>}
                    </li>
                  );
                })}
              </ol>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
