// Kural sihirbazı ⑤ Kanal ve mesaj ve ⑥ Özet adımları.
// Kanal: SMS (ek değişkenler {bayi_adi}, {islem_tarihi}), WhatsApp (özellik açıksa). Portal kanalı yok (müşteriler portal kullanmaz).
// Özet: kuralı tek cümleyle anlatır; ana eylemler sayfanın alt çubuğunda (Kuralı etkinleştir / Taslak kaydet).
import { MessageCircle, MessageSquare } from 'lucide-react';
import type { AutomationMeta, RuleConfig } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Badge } from '@anket/ui';
import { Note } from '../../../components/formBits';
import { AUTO_VARS, SMS_VARS } from '../../../lib/sms';
import { SmsComposer } from '../../wizard/SmsComposer';

interface StepProps {
  c: RuleConfig;
  errors: Record<string, string>;
  onChange: (patch: Partial<RuleConfig>) => void;
}

export function StepMessage({ c, errors, onChange, surveyTitle }: StepProps & { surveyTitle: string }) {
  const { t } = useTranslation('panel');
  const linkEnd = new Date(Date.now() + c.linkDays * 86400000);
  linkEnd.setHours(23, 0, 0, 0);
  return (
    <section className="st-card" aria-labelledby="rw-h5">
      <h2 id="rw-h5" className="st-card__title">{t('auto.step.message')}</h2>
      <div className="wz-chcards">
        <label className="wz-chcard is-on">
          <input type="checkbox" checked disabled />
          <MessageSquare size={18} />
          <span className="wz-chcard__body">
            <span className="wz-chcard__title">{t('waves.channel.sms')}</span>
            <span className="muted small">{t('wizard.ch.smsText')}</span>
          </span>
        </label>
        <label className="wz-chcard is-off">
          <input type="checkbox" checked={false} disabled />
          <MessageCircle size={18} />
          <span className="wz-chcard__body">
            <span className="wz-chcard__title">{t('waves.channel.whatsapp')} <Badge>{t('wizard.ch.soon')}</Badge></span>
            <span className="muted small">{t('wizard.ch.whatsappText')}</span>
          </span>
        </label>
      </div>
      <SmsComposer
        text={c.smsText}
        templateId=""
        templates={[]}
        surveyTitle={surveyTitle}
        endAt={`${linkEnd.getFullYear()}-${String(linkEnd.getMonth() + 1).padStart(2, '0')}-${String(linkEnd.getDate()).padStart(2, '0')}T23:00`}
        anonymous={false}
        smsPeople={null}
        error={errors.smsText}
        vars={[...SMS_VARS, ...AUTO_VARS]}
        onChange={(p) => p.smsText !== undefined && onChange({ smsText: p.smsText })}
      />
      <Note>{t('auto.w.noPortal')}</Note>
    </section>
  );
}

const lower = (x: string) => x.charAt(0).toLocaleLowerCase('tr-TR') + x.slice(1);

export function StepRuleSummary({ c, meta, surveyTitle }: { c: RuleConfig; meta: AutomationMeta; surveyTitle?: string }) {
  const { t } = useTranslation('panel');
  const ev = meta.events.find((e) => e.type === c.eventType)?.label ?? c.eventType;
  const delay =
    c.delay.kind === 'hours' ? t('auto.w.delayHours', { count: c.delay.hours })
    : c.delay.kind === 'nextDay' ? t('auto.w.delayNextDay', { time: c.delay.time })
    : t('auto.w.delayDays', { count: c.delay.days, time: c.delay.time });
  const scope = c.units.length ? t('auto.w.unitsSome', { count: c.units.length }) : t('auto.w.unitsAll');
  const freq = c.frequencyDays ? t('auto.w.sumFrequency', { count: c.frequencyDays }) : t('auto.w.sumNoFrequency');

  return (
    <section className="st-card" aria-labelledby="rw-h6">
      <h2 id="rw-h6" className="st-card__title">{t('auto.step.summary')}</h2>
      {/* Seçenek etiketleri büyük harfle başlar; cümle içinde küçük harfe çevrilir */}
      <p className="rw-sentence">{t('auto.w.sentence', { event: ev, scope: lower(scope), delay: lower(delay), freq })}</p>
      <dl className="wz-facts">
        <div><dt>{t('auto.w.name')}</dt><dd>{c.name || '—'}</dd></div>
        <div><dt>{t('wizard.survey.pick')}</dt><dd>{surveyTitle ?? '—'}</dd></div>
        <div><dt>{t('auto.w.window')}</dt><dd>{c.window ? `${c.window.from}–${c.window.to}` : t('auto.w.noWindow')}</dd></div>
        <div><dt>{t('auto.w.reminder')}</dt><dd>{c.reminder.enabled ? t('auto.w.sumReminder', { count: c.reminder.afterDays }) : t('wizard.review.noReminder')}</dd></div>
        <div><dt>{t('auto.w.followUp')}</dt><dd>{c.followUp.enabled ? t('auto.w.sumFollowUp') : t('auto.w.off')}</dd></div>
        <div><dt>{t('wizard.sch.privacy')}</dt><dd>{t('surveys.filter.named')}</dd></div>
      </dl>
    </section>
  );
}
