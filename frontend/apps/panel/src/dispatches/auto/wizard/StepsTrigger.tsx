// Kural sihirbazı ① Anket ve ② Tetikleyici adımları.
// Tetikleyici: olay türü (entegrasyonun olay kataloğundan), bayi/birim süzgeci (gönderim kapsamıyla sınırlı),
// kişi türü, işlem türü; olayda gelen kişi sistemde yoksa ne yapılacağı; sağda son 30 gün tahmini.
import { Select } from '../../../components/Select';
import { useQuery } from '@tanstack/react-query';
import { automationsApi, type AudienceScope, type AutomationMeta, type RuleConfig, type WizardSurvey } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Field } from '@anket/ui';
import { Note, RadioCard } from '../../../components/formBits';
import { useDebounced } from '../../../hooks/useDebounced';
import { UnitTree } from '../../wizard/audience/UnitTree';
import { OccurrenceField } from './OccurrenceField';

interface StepProps {
  c: RuleConfig;
  errors: Record<string, string>;
  onChange: (patch: Partial<RuleConfig>) => void;
}

export function StepRuleSurvey({ c, errors, onChange, surveys }: StepProps & { surveys: WizardSurvey[] }) {
  const { t } = useTranslation('panel');
  const err = (k: string) => (errors[k] ? t(`auto.err.${errors[k]}`) : undefined);
  // K12: otomatik gönderim isimlidir; anonim anket listede yok (sunucu da reddeder)
  const published = surveys.filter((s) => (s.status === 'active' || s.status === 'scheduled') && s.privacy === 'named');
  return (
    <section className="st-card" aria-labelledby="rw-h1">
      <h2 id="rw-h1" className="st-card__title">{t('auto.step.survey')}</h2>
      <Field label={t('wizard.survey.pick')} htmlFor="rw-survey" hint={t('auto.w.surveyHint')} error={err('surveyId')}>
        <Select searchable id="rw-survey" className="ui-input" value={c.surveyId ?? ''} onChange={(e) => onChange({ surveyId: e.target.value || null })}>
          <option value="">{t('wizard.survey.placeholder')}</option>
          {published.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
        </Select>
      </Field>
      <p className="muted small">{t('auto.w.namedOnly')}</p>
      <Field label={t('auto.w.name')} htmlFor="rw-name" hint={t('auto.w.nameHint')} error={err('name')}>
        <input id="rw-name" className="ui-input" maxLength={80} value={c.name} onChange={(e) => onChange({ name: e.target.value })} />
      </Field>
    </section>
  );
}

export function StepTrigger({ c, onChange, meta, scope }: StepProps & { meta: AutomationMeta; scope?: AudienceScope }) {
  const { t } = useTranslation('panel');
  const ev = meta.events.find((e) => e.type === c.eventType);
  const toggle = (id: string) => onChange({ units: c.units.includes(id) ? c.units.filter((x) => x !== id) : [...c.units, id] });
  const debounced = useDebounced(c, 400);
  const est = useQuery({ queryKey: ['automations', 'estimate', debounced], queryFn: () => automationsApi.estimate(debounced), placeholderData: (p) => p });

  return (
    <section className="st-card" aria-labelledby="rw-h2">
      <h2 id="rw-h2" className="st-card__title">{t('auto.step.trigger')}</h2>
      {est.data && <Note>{t('auto.w.estimate', { count: est.data.events })}</Note>}
      <div className="wz-row">
        <Field label={t('auto.w.event')} htmlFor="rw-event">
          <Select id="rw-event" className="ui-input" value={c.eventType} onChange={(e) => onChange({ eventType: e.target.value, category: null })}>
            {meta.events.map((e) => <option key={e.type} value={e.type}>{e.label}</option>)}
          </Select>
        </Field>
        {!!ev?.categories?.length && (
          <Field label={t('auto.w.category')} htmlFor="rw-cat">
            <Select id="rw-cat" className="ui-input" value={c.category ?? ''} onChange={(e) => onChange({ category: e.target.value || null })}>
              <option value="">{t('auto.w.categoryAll')}</option>
              {ev?.categories.map((x) => <option key={x.code} value={x.code}>{x.label}</option>)}
            </Select>
          </Field>
        )}
        <Field label={t('auto.w.personType')} htmlFor="rw-type">
          <Select id="rw-type" className="ui-input" value={c.personType} onChange={(e) => onChange({ personType: e.target.value })}>
            {meta.audiences.map((x) => <option key={x.code} value={x.code}>{x.label}</option>)}
          </Select>
        </Field>
      </div>

      <h3 className="wz-sub">{t('auto.w.units')}</h3>
      <p className="muted small">{c.units.length ? t('auto.w.unitsSome', { count: c.units.length }) : t('auto.w.unitsAll')}</p>
      {scope && (
        <div className="rw-tree">
          {/* Ağacın tamamı: müşteri bayide, çalışan merkez biriminde olabilir. */}
          <UnitTree units={scope.units} selected={c.units} cascade label={t('auto.w.units')} onToggle={toggle} />
        </div>
      )}

      <OccurrenceField c={c} hasCategories={!!ev?.categories?.length} onChange={onChange} />

      <h3 className="wz-sub">{t('auto.w.missing')}</h3>
      <div className="radio-cards" role="radiogroup" aria-label={t('auto.w.missing')}>
        <RadioCard checked={c.createMissing} onSelect={() => onChange({ createMissing: true })} title={t('auto.w.createMissing')} text={t('auto.w.createMissingText')} />
        <RadioCard checked={!c.createMissing} onSelect={() => onChange({ createMissing: false })} title={t('auto.w.skipMissing')} />
      </div>
    </section>
  );
}
