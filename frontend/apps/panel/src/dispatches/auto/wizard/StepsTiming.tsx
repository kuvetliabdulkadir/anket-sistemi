// Kural sihirbazı ③ Zamanlama ve ④ Kurallar adımları.
// Zamanlama: gecikme (olaydan N saat sonra / ertesi gün saat … / N gün sonra saat …), gönderim saat penceresi
// (pencere dışına düşen davet pencerenin başına kayar; gece SMS gitmesin), kural geçerlilik aralığı.
// Kurallar: sıklık sınırı, son N günde başka anket aldıysa gönderme, link süresi, hatırlatma (en fazla 1, K11-a),
// gizlilik İsimli (sabit, K15-a), takip listesi (müşteri izniyle, K17-a).
import { Lock } from 'lucide-react';
import type { AutomationMeta, RuleConfig } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Field, Switch } from '@anket/ui';
import { Note, RadioCard } from '../../../components/formBits';
import { DateInput, TimeInput } from '../../../components/DateInput';

interface StepProps {
  c: RuleConfig;
  errors: Record<string, string>;
  onChange: (patch: Partial<RuleConfig>) => void;
}

const num = (v: string) => Math.max(0, Math.floor(Number(v) || 0));

export function StepTiming({ c, errors, onChange, meta }: StepProps & { meta: AutomationMeta }) {
  const { t } = useTranslation('panel');
  const d = c.delay;
  const maxGun = meta.limits.delayDaysMax;
  const err = (k: string) => (errors[k] ? t(`auto.err.${errors[k]}`, { max: maxGun }) : undefined);
  const setD = (p: Partial<RuleConfig['delay']>) => onChange({ delay: { ...d, ...p } });
  return (
    <section className="st-card" aria-labelledby="rw-h3">
      <h2 id="rw-h3" className="st-card__title">{t('auto.step.timing')}</h2>
      <h3 className="wz-sub">{t('auto.w.delay')}</h3>
      <div className="radio-cards rw-delay" role="radiogroup" aria-label={t('auto.w.delay')}>
        <RadioCard checked={d.kind === 'hours'} onSelect={() => setD({ kind: 'hours' })} title={t('auto.w.delayHours', { count: d.hours })} />
        <RadioCard checked={d.kind === 'nextDay'} onSelect={() => setD({ kind: 'nextDay' })} title={t('auto.w.delayNextDay', { time: d.time })} />
        <RadioCard checked={d.kind === 'days'} onSelect={() => setD({ kind: 'days' })} title={t('auto.w.delayDays', { count: d.days, time: d.time })} />
      </div>
      <div className="wz-row">
        {d.kind === 'hours' && (
          <Field label={t('auto.w.hours')} htmlFor="rw-hours" error={err('hours')}>
            <input id="rw-hours" type="number" min={1} max={72} className="ui-input ui-input--short" value={d.hours} onChange={(e) => setD({ hours: num(e.target.value) })} />
          </Field>
        )}
        {d.kind === 'days' && (
          <Field label={t('auto.w.days')} htmlFor="rw-days" error={err('days')}>
            <input id="rw-days" type="number" min={1} max={maxGun} className="ui-input ui-input--short" value={d.days} onChange={(e) => setD({ days: num(e.target.value) })} />
          </Field>
        )}
        {d.kind !== 'hours' && (
          <Field label={t('auto.w.time')} htmlFor="rw-time">
            <TimeInput id="rw-time" value={d.time} onChange={(e) => setD({ time: e.target.value })} />
          </Field>
        )}
      </div>

      <Switch
        checked={!!c.window}
        onChange={(v) => onChange({ window: v ? { from: '09:00', to: '21:00' } : null })}
        label={t('auto.w.window')}
        hint={t('auto.w.windowHint')}
      />
      {c.window && (
        <div className="wz-row">
          <Field label={t('auto.w.from')} htmlFor="rw-wfrom">
            <TimeInput id="rw-wfrom" value={c.window.from} onChange={(e) => onChange({ window: { ...c.window!, from: e.target.value } })} />
          </Field>
          <Field label={t('auto.w.to')} htmlFor="rw-wto">
            <TimeInput id="rw-wto" value={c.window.to} onChange={(e) => onChange({ window: { ...c.window!, to: e.target.value } })} />
          </Field>
        </div>
      )}

      <h3 className="wz-sub">{t('auto.w.validity')}</h3>
      <div className="wz-row">
        <Field label={t('auto.w.validFrom')} htmlFor="rw-vf">
          <DateInput id="rw-vf" max={c.validTo || undefined} value={c.validFrom ?? ''} onChange={(e) => onChange({ validFrom: e.target.value || null })} />
        </Field>
        <Field label={t('auto.w.validTo')} htmlFor="rw-vt">
          <DateInput id="rw-vt" min={c.validFrom || undefined} value={c.validTo ?? ''} onChange={(e) => onChange({ validTo: e.target.value || null })} />
        </Field>
      </div>
    </section>
  );
}

export function StepRules({ c, errors, onChange, meta, anonymous = false }: StepProps & { meta: AutomationMeta; anonymous?: boolean }) {
  const { t } = useTranslation('panel');
  const err = (k: string) => (errors[k] ? t(`auto.err.${errors[k]}`) : undefined);
  return (
    <section className="st-card" aria-labelledby="rw-h4">
      <h2 id="rw-h4" className="st-card__title">{t('auto.step.rules')}</h2>
      <Switch checked={c.frequencyDays !== null} onChange={(v) => onChange({ frequencyDays: v ? 30 : null })} label={t('auto.w.frequency')} />
      {c.frequencyDays !== null && (
        <Field label={t('auto.w.frequencyDays')} htmlFor="rw-freq" error={err('frequencyDays')}>
          <input id="rw-freq" type="number" min={1} max={365} className="ui-input ui-input--short" value={c.frequencyDays} onChange={(e) => onChange({ frequencyDays: num(e.target.value) })} />
        </Field>
      )}
      <Switch checked={c.recentDays !== null} onChange={(v) => onChange({ recentDays: v ? 7 : null })} label={t('auto.w.recent')} />
      {c.recentDays !== null && (
        <Field label={t('auto.w.recentDays')} htmlFor="rw-recent" error={err('recentDays')}>
          <input id="rw-recent" type="number" min={1} max={90} className="ui-input ui-input--short" value={c.recentDays} onChange={(e) => onChange({ recentDays: num(e.target.value) })} />
        </Field>
      )}
      <Field label={t('auto.w.linkDays')} htmlFor="rw-link" error={err('linkDays')}>
        <input id="rw-link" type="number" min={1} max={30} className="ui-input ui-input--short" value={c.linkDays} onChange={(e) => onChange({ linkDays: num(e.target.value) })} />
      </Field>

      {/* Anonimde hatırlatma yok: kimin yanıtlamadığı belli olmasın (elle anonim gönderimle aynı) */}
      {!anonymous && <Switch checked={c.reminder.enabled} onChange={(v) => onChange({ reminder: { ...c.reminder, enabled: v } })} label={t('auto.w.reminder')} hint={t('auto.w.reminderHint')} />}
      {!anonymous && c.reminder.enabled && (
        <Field label={t('auto.w.reminderAfter')} htmlFor="rw-rem" error={err('reminder')}>
          <input id="rw-rem" type="number" min={1} max={7} className="ui-input ui-input--short" value={c.reminder.afterDays}
            onChange={(e) => onChange({ reminder: { ...c.reminder, afterDays: num(e.target.value) } })} />
        </Field>
      )}

      <h3 className="wz-sub">{t('wizard.sch.privacy')}</h3>
      <p className="locked-row"><Lock size={16} aria-hidden="true" />{anonymous ? t('auto.w.anonFixed') : t('auto.w.namedFixed')}</p>
      <Note>{anonymous ? t('auto.w.anonInfo') : t('auto.w.namedInfo')}</Note>

      <h3 className="wz-sub">{t('auto.w.followUp')}</h3>
      {anonymous && <p className="muted small">{t('auto.w.anonOff')}</p>}
      {!anonymous && <Switch checked={c.followUp.enabled} onChange={(v) => onChange({ followUp: { ...c.followUp, enabled: v } })} label={t('auto.w.followUpOn')} hint={t('auto.w.followUpHint')} />}
      {!anonymous && c.followUp.enabled && (
        <>
          <div className="wz-row">
            <Field label={t('auto.w.npsMax')} htmlFor="rw-nps">
              <input id="rw-nps" type="number" min={0} max={10} className="ui-input ui-input--short" value={c.followUp.npsMax} onChange={(e) => onChange({ followUp: { ...c.followUp, npsMax: Math.min(10, num(e.target.value)) } })} />
            </Field>
            <Field label={t('auto.w.scaleMax')} htmlFor="rw-scale">
              <input id="rw-scale" type="number" min={1} max={5} className="ui-input ui-input--short" value={c.followUp.scaleMax} onChange={(e) => onChange({ followUp: { ...c.followUp, scaleMax: Math.min(5, num(e.target.value)) } })} />
            </Field>
          </div>
          {!meta.canFollowUp && <Note tone="warn">{t('auto.w.followUpNoPerm')}</Note>}
        </>
      )}
    </section>
  );
}
