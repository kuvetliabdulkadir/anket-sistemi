// Kural sihirbazı ⑤ Kanal ve mesaj ve ⑥ Özet adımları.
// Kanal ve mesaj alanları planlı sihirbazla ortak (ChannelFields); burada yalnız otomatiğe özgü değişkenler verilir.
// Özet: kuralı tek cümleyle anlatır; ana eylemler sayfanın alt çubuğunda (Kuralı etkinleştir / Taslak kaydet).
import type { AutomationMeta, Me, RuleConfig, WizardMeta } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { ChannelFields } from '../../wizard/ChannelFields';

interface StepProps {
  c: RuleConfig;
  errors: Record<string, string>;
  onChange: (patch: Partial<RuleConfig>) => void;
}

export function StepMessage({ c, errors, onChange, surveyTitle, meta, me, anonymous = false }: StepProps & { surveyTitle: string; meta: WizardMeta; me: Me; anonymous?: boolean }) {
  const { t } = useTranslation('panel');
  const linkEnd = new Date(Date.now() + c.linkDays * 86400000);
  linkEnd.setHours(23, 0, 0, 0);
  // WhatsApp seçilince varsayılan onaylı şablon hazır gelir (planlıdaki gibi)
  const change = (p: Partial<RuleConfig>) => {
    if (p.channels?.includes('whatsapp') && !c.waTemplateId) {
      const d = meta.waTemplates.find((x) => x.isDefault) ?? meta.waTemplates[0];
      if (d) p = { ...p, waTemplateId: d.id };
    }
    onChange(p);
  };
  return (
    <section className="st-card" aria-labelledby="rw-h5">
      <h2 id="rw-h5" className="st-card__title">{t('auto.step.message')}</h2>
      <ChannelFields
        value={c}
        onChange={change}
        meta={meta}
        me={me}
        errors={errors}
        extra={{
          surveyId: c.surveyId,
          surveyTitle,
          endAt: `${linkEnd.getFullYear()}-${String(linkEnd.getMonth() + 1).padStart(2, '0')}-${String(linkEnd.getDate()).padStart(2, '0')}T23:00`,
          anonymous,
          smsPeople: null,
          events: true,
        }}
      />
    </section>
  );
}

const lower = (x: string) => x.charAt(0).toLocaleLowerCase('tr-TR') + x.slice(1);

export function StepRuleSummary({ c, meta, surveyTitle, anonymous = false }: { c: RuleConfig; meta: AutomationMeta; surveyTitle?: string; anonymous?: boolean }) {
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
        {/* Anonimde hatırlatma ve iletişim onayı yok (sunucu da uygulamaz) */}
        <div><dt>{t('auto.w.reminder')}</dt><dd>{anonymous ? t('auto.w.anonOff') : c.reminder.enabled ? t('auto.w.sumReminder', { count: c.reminder.afterDays }) : t('wizard.review.noReminder')}</dd></div>
        <div><dt>{t('auto.w.followUp')}</dt><dd>{anonymous ? t('auto.w.anonOff') : c.followUp.enabled ? t('auto.w.sumFollowUp') : t('auto.w.off')}</dd></div>
        <div>
          <dt>{t('auto.w.channels')}</dt>
          <dd>
            {c.channels.map((x) => t(`waves.channel.${x}`)).join(' → ')}
            {c.channels.length > 1 && ` (${t(c.sendMode === 'all' ? 'auto.w.sumAll' : 'auto.w.sumSequential')})`}
          </dd>
        </div>
        <div><dt>{t('wizard.sch.privacy')}</dt><dd>{anonymous ? t('surveys.filter.anonymous') : t('surveys.filter.named')}</dd></div>
      </dl>
    </section>
  );
}
