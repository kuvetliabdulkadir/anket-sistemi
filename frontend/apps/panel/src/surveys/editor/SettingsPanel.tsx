// Sağ panel (tasarım 5.1): seçili sorunun ayarları. Hangi blokların çıkacağı TYPE_META[tip].settings'ten gelir.
import { Select } from '../../components/Select';
import { AlertTriangle, BookmarkPlus, GitBranch, Trash2 } from 'lucide-react';
import type { PrivacyMode, Question, QuestionType } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Field, Switch } from '@anket/ui';
import { Block } from './settings/Blocks';
import { LogicBuilder } from './settings/LogicBuilder';
import { TYPE_META, TYPES } from './typeMeta';
import type { Issue } from './validate';

interface Props {
  question: Question | null;
  number: number;
  allQuestions: Question[]; // kural kurucu için (yalnız öncekiler seçilebilir)
  privacy: PrivacyMode;
  reportTags: string[];
  issues: Issue[];
  readOnly: boolean;
  onChange: (patch: Partial<Question>) => void;
  onChangeType: (type: QuestionType) => void;
  onSaveToBank: () => void;
  onRemove: () => void;
}

export function SettingsPanel({ question: q, number, allQuestions, privacy, reportTags, issues, readOnly, onChange, onChangeType, onSaveToBank, onRemove }: Props) {
  const { t } = useTranslation('panel');

  if (!q) {
    return (
      <aside className="ed-right" aria-label={t('editor.settings')}>
        <p className="muted ed-right__empty">{t('editor.selectQuestion')}</p>
      </aside>
    );
  }
  const meta = TYPE_META[q.type];
  const TypeIcon = meta.icon;

  return (
    <aside className="ed-right" aria-label={t('editor.settings')}>
      <header className="rp-head">
        <span className="rp-head__icon"><TypeIcon size={16} /></span>
        <div>
          <h2 className="rp-head__title">{t('editor.settingsFor', { n: number })}</h2>
          <span className="rp-head__type">{t(`qtype.${q.type}`)}</span>
        </div>
      </header>

      {issues.length > 0 && (
        <ul className="ed-issues rp-issues">
          {issues.map((i, k) => (
            <li key={k} className={i.level === 'error' ? 'is-error' : 'is-warning'}>
              <AlertTriangle size={14} aria-hidden="true" />
              {t(`issue.${i.code}`)}
            </li>
          ))}
        </ul>
      )}

      <fieldset disabled={readOnly} className="ed-right__form">
        {/* Temel */}
        <section className="rp-sec">
          <h3 className="rp-sec__title">{t('editor.rp.basic')}</h3>
          <Field label={t('editor.s.type')} htmlFor="s-type" hint={meta.compatible.length ? undefined : t('editor.s.typeHint')}>
            <Select id="s-type" className="ui-input" value={q.type} onChange={(e) => onChangeType(e.target.value as QuestionType)}>
              {TYPES.map((ty) => (
                <option key={ty} value={ty}>{t(`qtype.${ty}`)}</option>
              ))}
            </Select>
          </Field>
          <Switch checked={q.required} onChange={(required) => onChange({ required })} label={t('editor.s.required')} disabled={readOnly} />
          <Field label={t('editor.s.description')} htmlFor="s-desc" hint={t('editor.s.descriptionHint')}>
            <textarea
              id="s-desc"
              className="ui-input"
              rows={2}
              maxLength={500}
              value={q.description ?? ''}
              onChange={(e) => onChange({ description: e.target.value || undefined })}
            />
          </Field>
        </section>

        {/* Tipe özel ayarlar */}
        {meta.settings.length > 0 && (
          <section className="rp-sec">
            <h3 className="rp-sec__title">{t('editor.rp.typeSettings', { type: t(`qtype.${q.type}`) })}</h3>
            {meta.settings.map((b) => (
              <Block key={b} block={b} q={q} privacy={privacy} onChange={onChange} readOnly={readOnly} />
            ))}
          </section>
        )}

        {/* Rapor */}
        <section className="rp-sec">
          <h3 className="rp-sec__title">{t('editor.rp.report')}</h3>
          <Field label={t('editor.s.reportTag')} htmlFor="s-tag" hint={t('editor.s.reportTagHint')}>
            <Select id="s-tag" className="ui-input" value={q.reportTag ?? ''} onChange={(e) => onChange({ reportTag: e.target.value || undefined })}>
              <option value="">{t('editor.s.noTag')}</option>
              {reportTags.map((tag) => <option key={tag} value={tag}>{tag}</option>)}
            </Select>
          </Field>
        </section>

        {/* Koşullu gösterim */}
        <section className="rp-sec">
          <h3 className="rp-sec__title"><GitBranch size={13} aria-hidden="true" /> {t('editor.s.logic')}</h3>
          <LogicBuilder question={q} all={allQuestions} readOnly={readOnly} onChange={(logic) => onChange({ logic })} />
        </section>
      </fieldset>

      {!readOnly && (
        <div className="rp-actions">
          <Button variant="secondary" size="sm" icon={BookmarkPlus} onClick={onSaveToBank}>{t('editor.q.saveToBank')}</Button>
          <Button variant="ghost" size="sm" icon={Trash2} className="is-danger-text" onClick={onRemove}>{t('editor.q.remove')}</Button>
        </div>
      )}
    </aside>
  );
}
