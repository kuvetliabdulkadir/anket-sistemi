// Adım 4 — Zamanlama ve kurallar: başlangıç (hemen / ileri tarih), bitiş, hatırlatma (yalnız isimli, K11),
// link kuralları, gizlilik modu (gönderim başlayınca değiştirilemez) ve eşik bilgisi (salt okunur).
import { Select } from '../../components/Select';
import { useState } from 'react';
import { ShieldCheck, UserRound } from 'lucide-react';
import type { WizardMeta } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Field, Switch } from '@anket/ui';
import { Note, RadioCard } from '../../components/formBits';
import { repeatOf, type Repeat, type WizardState } from './state';
import { panelToday, DateInput, DateTimeInput } from '../../components/DateInput';

interface Props {
  s: WizardState;
  meta: WizardMeta;
  errors: Record<string, string>;
  onChange: (next: WizardState) => void;
}

export function StepSchedule({ s, meta, errors, onChange }: Props) {
  const { t } = useTranslation('panel');
  const [reminderOff, setReminderOff] = useState(false); // anonime geçince kapanan hatırlatma bilgisi
  const sv = meta.surveys.find((x) => x.id === s.surveyId);
  const err = (k: string) => (errors[k] ? t(`wizard.err.${errors[k]}`) : undefined);
  const anon = s.privacy === 'anonymous';
  const r = s.reminder;
  const setR = (p: Partial<WizardState['reminder']>) => onChange({ ...s, reminder: { ...r, ...p } });
  const rp = repeatOf(s);
  const setRp = (p: Partial<Repeat>) => onChange({ ...s, repeat: { ...rp, ...p } });
  const cadences: Repeat['cadence'][] = ['monthly', 'quarterly', 'semiannual', 'yearly', 'weeks'];

  function setPrivacy(p: WizardState['privacy']) {
    if (p === 'anonymous' && r.enabled) setReminderOff(true);
    if (p === 'named') setReminderOff(false);
    onChange({ ...s, privacy: p, ack: false, reminder: { ...r, enabled: p === 'named' ? r.enabled : false } });
  }

  return (
    <section className="st-card wz-schedule" aria-labelledby="wz-h4">
      <h2 id="wz-h4" className="st-card__title">{t('wizard.step.schedule')}</h2>

      <h3 className="wz-sub">{t('wizard.sch.start')}</h3>
      <div className="radio-cards" role="radiogroup" aria-label={t('wizard.sch.start')}>
        <RadioCard checked={s.startMode === 'now'} onSelect={() => onChange({ ...s, startMode: 'now' })} title={t('wizard.sch.now')} />
        <RadioCard checked={s.startMode === 'later'} onSelect={() => onChange({ ...s, startMode: 'later' })} title={t('wizard.sch.later')} />
      </div>
      <div className="wz-row">
        {s.startMode === 'later' && (
          <Field label={t('wizard.sch.startAt')} htmlFor="wz-start" hint={t('wizard.sch.tz')} error={err('startAt')}>
            <DateTimeInput id="wz-start" value={s.startAt} onChange={(e) => onChange({ ...s, startAt: e.target.value })} />
          </Field>
        )}
        <Field label={t('wizard.sch.endAt')} htmlFor="wz-end" hint={sv ? t('wizard.sch.endHint', { count: sv.defaultDays }) : undefined} error={err('endAt')}>
          <DateTimeInput id="wz-end" min={s.startMode === 'later' ? s.startAt.slice(0, 10) : panelToday()} value={s.endAt} onChange={(e) => onChange({ ...s, endAt: e.target.value })} />
        </Field>
      </div>

      {/* Faz 6: tekrar. Açıkken gönderim yerine tanım açılır; her dönemi sunucu açar */}
      <h3 className="wz-sub">{t('wizard.sch.repeat')}</h3>
      <Switch checked={rp.on} onChange={(v) => setRp({ on: v })} label={t('wizard.sch.repeatOn')} hint={t('wizard.sch.repeatHint')} />
      {rp.on && (
        <div className="wz-repeat">
          <div className="wz-row">
            <Field label={t('wizard.sch.cadence')} htmlFor="wz-cad" error={err('repeat')}>
              <Select id="wz-cad" className="ui-input" value={rp.cadence} onChange={(e) => setRp({ cadence: e.target.value as Repeat['cadence'] })}>
                {cadences.map((c) => <option key={c} value={c}>{t(`rec.cadence.${c}`, { count: rp.everyWeeks })}</option>)}
              </Select>
            </Field>
            {rp.cadence === 'weeks' && (
              <Field label={t('wizard.sch.everyWeeks')} htmlFor="wz-weeks">
                <input id="wz-weeks" type="number" min={1} max={26} className="ui-input ui-input--short" value={rp.everyWeeks}
                  onChange={(e) => setRp({ everyWeeks: Number(e.target.value) })} />
              </Field>
            )}
            <Field label={t('wizard.sch.repeatEnd')} htmlFor="wz-rend" error={err('repeatEnd')}>
              <Select id="wz-rend" className="ui-input" value={rp.end} onChange={(e) => setRp({ end: e.target.value as Repeat['end'] })}>
                <option value="none">{t('wizard.sch.repeatEndNone')}</option>
                <option value="date">{t('wizard.sch.repeatEndDate')}</option>
                <option value="count">{t('wizard.sch.repeatEndCount')}</option>
              </Select>
            </Field>
            {rp.end === 'date' && (
              <Field label={t('wizard.sch.endsOn')} htmlFor="wz-endson">
                <DateInput id="wz-endson" min={panelToday()} value={rp.endsOn} onChange={(e) => setRp({ endsOn: e.target.value })} />
              </Field>
            )}
            {rp.end === 'count' && (
              <Field label={t('wizard.sch.maxRuns')} htmlFor="wz-maxruns">
                <input id="wz-maxruns" type="number" min={2} max={120} className="ui-input ui-input--short" value={rp.maxRuns}
                  onChange={(e) => setRp({ maxRuns: Number(e.target.value) })} />
              </Field>
            )}
          </div>
          <Note>{t('wizard.sch.repeatNote')}</Note>
        </div>
      )}

      <h3 className="wz-sub">{t('wizard.sch.privacy')}</h3>
      <div className="radio-cards" role="radiogroup" aria-label={t('wizard.sch.privacy')}>
        <RadioCard checked={anon} onSelect={() => setPrivacy('anonymous')} icon={<ShieldCheck size={16} />} title={t('surveys.filter.anonymous')} text={t('wizard.sch.anonText')} />
        <RadioCard
          checked={!anon}
          disabled={!meta.canNamed}
          onSelect={() => setPrivacy('named')}
          icon={<UserRound size={16} />}
          title={t('surveys.filter.named')}
          text={meta.canNamed ? t('wizard.sch.namedText') : t('wizard.sch.namedNoPerm')}
        />
      </div>
      <Note tone="warn">{t('wizard.sch.privacyLock')}</Note>
      {anon && sv && <p className="muted small">{t('wizard.sch.threshold', { count: sv.threshold })}</p>}

      <h3 className="wz-sub">{t('wizard.sch.reminder')}</h3>
      <div className={'wz-reminder' + (anon ? ' is-locked' : '')}>
        {anon ? (
          <Note>{t('wizard.sch.reminderAnon')}</Note>
        ) : (
          <>
            <Switch checked={r.enabled} onChange={(v) => setR({ enabled: v })} label={t('wizard.sch.reminderOn')} hint={t('wizard.sch.reminderHint')} />
            {r.enabled && (
              <div className="wz-row">
                <Field label={t('wizard.sch.everyDays')} htmlFor="wz-every" error={err('reminder')}>
                  <input id="wz-every" type="number" min={1} max={14} className="ui-input ui-input--short" value={r.everyDays}
                    onChange={(e) => setR({ everyDays: Number(e.target.value) })} />
                </Field>
                <Field label={t('wizard.sch.maxCount')} htmlFor="wz-max">
                  <input id="wz-max" type="number" min={1} max={3} className="ui-input ui-input--short" value={r.maxCount}
                    onChange={(e) => setR({ maxCount: Number(e.target.value) })} />
                </Field>
                <Field label={t('wizard.sch.reminderTpl')} htmlFor="wz-rtpl">
                  <Select id="wz-rtpl" className="ui-input" value={r.templateId} onChange={(e) => setR({ templateId: e.target.value })}>
                    {meta.templates.filter((x) => x.kind === 'reminder').map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                  </Select>
                </Field>
              </div>
            )}
          </>
        )}
        {anon && reminderOff && <p className="muted small" role="status">{t('wizard.sch.reminderTurnedOff')}</p>}
      </div>

      <h3 className="wz-sub">{t('wizard.sch.links')}</h3>
      <Switch checked disabled onChange={() => undefined} label={t('wizard.sch.singleUse')} hint={t('wizard.sch.singleUseHint')} />
      <Switch checked={s.singleDevice} onChange={(v) => onChange({ ...s, singleDevice: v })} label={t('wizard.sch.singleDevice')} />
      {s.singleDevice && (
        <Field label={t('wizard.sch.takeover')} htmlFor="wz-takeover">
          <Select id="wz-takeover" className="ui-input" value={s.takeover} onChange={(e) => onChange({ ...s, takeover: e.target.value as WizardState['takeover'] })}>
            <option value="sms">{t('wizard.sch.takeoverSms')}</option>
            <option value="none">{t('wizard.sch.takeoverNone')}</option>
          </Select>
        </Field>
      )}
    </section>
  );
}
