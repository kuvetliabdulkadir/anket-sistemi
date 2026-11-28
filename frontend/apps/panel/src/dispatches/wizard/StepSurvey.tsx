// Adım 1 — Anket: kendi anketlerinden seçim (taslak seçilirse "Önce yayınlayın"), sürüm bilgisi, gönderim adı.
import { Select } from '../../components/Select';
import { Link } from 'react-router';
import type { WizardMeta } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Field, PrivacyBadge } from '@anket/ui';
import { Note } from '../../components/formBits';
import { applySurvey, type WizardState } from './state';

interface Props {
  s: WizardState;
  meta: WizardMeta;
  errors: Record<string, string>;
  onChange: (next: WizardState) => void;
}

export function StepSurvey({ s, meta, errors, onChange }: Props) {
  const { t } = useTranslation('panel');
  const sv = meta.surveys.find((x) => x.id === s.surveyId);
  const err = (k: string) => (errors[k] ? t(`wizard.err.${errors[k]}`) : undefined);

  return (
    <section className="st-card" aria-labelledby="wz-h1">
      <h2 id="wz-h1" className="st-card__title">{t('wizard.step.survey')}</h2>

      <Field label={t('wizard.survey.pick')} htmlFor="wz-survey" error={errors.survey === 'surveyRequired' ? err('survey') : undefined}>
        <Select
          searchable
          id="wz-survey"
          className="ui-input"
          value={s.surveyId ?? ''}
          onChange={(e) => {
            const next = meta.surveys.find((x) => x.id === e.target.value);
            onChange(next ? applySurvey(s, next) : { ...s, surveyId: null });
          }}
        >
          <option value="">{t('wizard.survey.placeholder')}</option>
          {meta.surveys.map((x) => (
            <option key={x.id} value={x.id}>
              {x.status === 'draft' ? t('wizard.survey.draftOption', { title: x.title }) : x.title}
            </option>
          ))}
        </Select>
      </Field>

      {sv?.status === 'draft' && (
        <Note tone="warn">
          {t('wizard.survey.draftWarn')} <Link className="link-btn" to={`/anketler/${sv.id}/duzenle`}>{t('wizard.survey.toEditor')}</Link>
        </Note>
      )}

      {sv && sv.status !== 'draft' && (
        <dl className="wz-facts">
          <div><dt>{t('wizard.survey.version')}</dt><dd>{t('surveys.version', { n: sv.version })}</dd></div>
          <div><dt>{t('wizard.survey.questions')}</dt><dd>{sv.questionCount}</dd></div>
          <div>
            <dt>{t('wizard.survey.privacy')}</dt>
            <dd><PrivacyBadge anonymous={sv.privacy === 'anonymous'} label={t(`surveys.filter.${sv.privacy === 'anonymous' ? 'anonymous' : 'named'}`)} /></dd>
          </div>
          <div><dt>{t('wizard.survey.days')}</dt><dd>{t('wizard.survey.daysValue', { count: sv.defaultDays })}</dd></div>
        </dl>
      )}

      <Field label={t('wizard.survey.name')} htmlFor="wz-name" hint={t('wizard.survey.nameHint')} error={err('name')}>
        <input
          id="wz-name"
          className="ui-input"
          value={s.name}
          maxLength={120}
          disabled={!sv}
          onChange={(e) => onChange({ ...s, name: e.target.value })}
        />
      </Field>
    </section>
  );
}
