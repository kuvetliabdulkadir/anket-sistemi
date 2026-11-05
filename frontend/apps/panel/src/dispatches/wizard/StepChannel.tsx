// Adım 3 — Kanal: SMS, Portal (Bekleyen Anketlerim), WhatsApp (Ayarlardan açılmadıysa soluk + "Yakında").
// En az bir kanal seçilmeli. SMS ve portal aynı daveti kullanır: kişi bir yerden doldurunca diğeri kapanır.
import type { ComponentType } from 'react';
import { Inbox, MessageCircle, MessageSquare } from 'lucide-react';
import type { AudiencePreview, Channel, Me, WizardMeta } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Badge } from '@anket/ui';
import { can } from '../../auth';
import { Note } from '../../components/formBits';
import { SmsComposer } from './SmsComposer';
import type { WizardState } from './state';

interface Props {
  s: WizardState;
  meta: WizardMeta;
  me: Me;
  preview?: AudiencePreview;
  errors: Record<string, string>;
  onChange: (next: WizardState) => void;
}

const ICONS: Record<Channel, ComponentType<{ size?: number }>> = { sms: MessageSquare, portal: Inbox, whatsapp: MessageCircle };

export function StepChannel({ s, meta, me, preview, errors, onChange }: Props) {
  const { t } = useTranslation('panel');
  const sv = meta.surveys.find((x) => x.id === s.surveyId);
  const allowed: Record<Channel, boolean> = {
    sms: can(me, 'channel.sms') && meta.features.smsProvider,
    portal: can(me, 'channel.portal'),
    whatsapp: meta.features.whatsapp && can(me, 'channel.whatsapp'),
  };
  const flip = (c: Channel) =>
    onChange({ ...s, channels: s.channels.includes(c) ? s.channels.filter((x) => x !== c) : [...s.channels, c] });
  const smsPeople = preview ? preview.total - preview.noPhone - preview.noSms : null;

  const card = (c: Channel) => {
    const Icon = ICONS[c];
    const on = s.channels.includes(c);
    return (
      <label key={c} className={'wz-chcard' + (on ? ' is-on' : '') + (!allowed[c] ? ' is-off' : '')}>
        <input type="checkbox" checked={on} disabled={!allowed[c]} onChange={() => flip(c)} />
        <Icon size={18} />
        <span className="wz-chcard__body">
          <span className="wz-chcard__title">
            {t(`waves.channel.${c}`)}
            {c === 'whatsapp' && !meta.features.whatsapp && <Badge>{t('wizard.ch.soon')}</Badge>}
          </span>
          <span className="muted small">{t(`wizard.ch.${c}Text`)}</span>
        </span>
      </label>
    );
  };

  return (
    <section className="st-card" aria-labelledby="wz-h3">
      <h2 id="wz-h3" className="st-card__title">{t('wizard.step.channel')}</h2>
      <div className="wz-chcards" role="group" aria-label={t('wizard.step.channel')}>
        {(['sms', 'portal', 'whatsapp'] as Channel[]).map(card)}
      </div>
      {errors.channels && <p className="form-error" role="alert">{t(`wizard.err.${errors.channels}`)}</p>}

      {s.channels.includes('sms') && (
        <SmsComposer
          text={s.smsText}
          templateId={s.smsTemplateId}
          templates={meta.templates}
          surveyTitle={sv?.title ?? ''}
          endAt={s.endAt}
          anonymous={s.privacy === 'anonymous'}
          smsPeople={smsPeople}
          error={errors.smsText}
          onChange={(p) => onChange({ ...s, ...p })}
        />
      )}
      {s.channels.includes('portal') && <Note>{t('wizard.ch.portalNote')}</Note>}
      {s.channels.length === 1 && s.channels[0] === 'portal' && preview && preview.noPortal > 0 && (
        <Note tone="warn">{t('wizard.ch.portalOnlyWarn', { count: preview.noPortal })}</Note>
      )}
    </section>
  );
}
