// Adım 3 — Kanal (çok kanallı 27 Kasım): SMS, WhatsApp, E-posta. En az bir kanal seçilmeli.
//   Birden fazla kanal: sıra (yukarı/aşağı; varsayılan SMS → WhatsApp → E-posta) + mod:
//     Sırayla       kişiye tek mesaj; olmazsa (izin yok, adres yok, teslim edilemedi) sıradaki kanal
//     Hepsine birden uygun her kanaldan aynı link
//   Kanal başına şablon: SMS metni (düzenlenir), WhatsApp onaylı şablon, e-posta şablonu (ya da yerleşik metin).
// Kanal Ayarlar'dan açılmadıysa / izin yoksa kart soluk.
import type { ComponentType } from 'react';
import { useMutation } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Mail, MessageCircle, MessageSquare, Send } from 'lucide-react';
import { ApiError, wizardApi, type AudiencePreview, type Channel, type Me, type WizardMeta } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Badge, Button, Field } from '@anket/ui';
import { can } from '../../auth';
import { Note } from '../../components/formBits';
import { Select } from '../../components/Select';
import { useToast } from '../../toast';
import { SmsComposer } from './SmsComposer';
import { KANAL_SIRASI, kanalEkle, kanalTasi, type WizardState } from './state';

interface Props {
  s: WizardState;
  meta: WizardMeta;
  me: Me;
  preview?: AudiencePreview;
  errors: Record<string, string>;
  onChange: (next: WizardState) => void;
}

const ICONS: Record<Channel, ComponentType<{ size?: number }>> = { sms: MessageSquare, whatsapp: MessageCircle, email: Mail };

export function StepChannel({ s, meta, me, preview, errors, onChange }: Props) {
  const { t } = useTranslation('panel');
  const toast = useToast();
  const sv = meta.surveys.find((x) => x.id === s.surveyId);
  const allowed: Record<Channel, boolean> = {
    sms: can(me, 'channel.sms') && meta.features.smsProvider,
    whatsapp: meta.features.whatsapp && can(me, 'channel.whatsapp'),
    email: meta.features.email && can(me, 'channel.email'),
  };
  // Kanal kapalıysa sebebi: Ayarlar'da açılmamış mı, yetki mi
  const kapaliNeden = (c: Channel) =>
    c === 'whatsapp' && !meta.features.whatsapp ? 'off' : c === 'email' && !meta.features.email ? 'emailOff' : 'perm';
  const flip = (c: Channel) =>
    onChange({ ...s, channels: s.channels.includes(c) ? s.channels.filter((x) => x !== c) : kanalEkle(s.channels, c) });
  const smsPeople = preview ? preview.total - preview.noPhone - preview.noSms : null;
  const coklu = s.channels.length > 1;
  const mod = s.sendMode ?? 'sequential';

  const testPosta = useMutation({
    mutationFn: () => wizardApi.sendTestEmail({ surveyId: s.surveyId!, emailTemplateId: s.emailTemplateId || null }),
    onSuccess: () => toast(t('wizard.ch.testEmailSent')),
    onError: (e) => toast(e instanceof ApiError && e.code === 'RATE_LIMITED' ? t('wizard.ch.testLimit') : t('surveys.toast.error')),
  });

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
            {!allowed[c] && kapaliNeden(c) !== 'perm' && <Badge>{t('wizard.ch.notSet')}</Badge>}
          </span>
          <span className="muted small">{allowed[c] ? t(`wizard.ch.${c}Text`) : t(`wizard.ch.${kapaliNeden(c)}Text`)}</span>
        </span>
      </label>
    );
  };

  return (
    <section className="st-card" aria-labelledby="wz-h3">
      <h2 id="wz-h3" className="st-card__title">{t('wizard.step.channel')}</h2>
      <div className="wz-chcards" role="group" aria-label={t('wizard.step.channel')}>
        {KANAL_SIRASI.map(card)}
      </div>
      {errors.channels && <p className="form-error" role="alert">{t(`wizard.err.${errors.channels}`)}</p>}

      {coklu && (
        <div className="wz-order">
          <fieldset className="wz-mode">
            <legend className="wz-sub">{t('wizard.ch.modeTitle')}</legend>
            {(['sequential', 'all'] as const).map((m) => (
              <label key={m} className={'wz-mode__opt' + (mod === m ? ' is-on' : '')}>
                <input type="radio" name="wz-mode" checked={mod === m} onChange={() => onChange({ ...s, sendMode: m })} />
                <span>
                  <strong>{t(`wizard.ch.mode.${m}`)}</strong>
                  <span className="muted small">{t(`wizard.ch.mode.${m}Text`)}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <div>
            <p className="wz-sub">{t(mod === 'sequential' ? 'wizard.ch.orderTitle' : 'wizard.ch.orderAll')}</p>
            <ol className="wz-order__list">
              {s.channels.map((c, i) => (
                <li key={c}>
                  <span className="wz-order__no table__num">{i + 1}</span>
                  <span className="wz-order__name">{t(`waves.channel.${c}`)}</span>
                  <Button variant="ghost" size="sm" icon={ArrowUp} disabled={i === 0} aria-label={t('wizard.ch.up', { name: t(`waves.channel.${c}`) })}
                    onClick={() => onChange({ ...s, channels: kanalTasi(s.channels, c, -1) })} />
                  <Button variant="ghost" size="sm" icon={ArrowDown} disabled={i === s.channels.length - 1} aria-label={t('wizard.ch.down', { name: t(`waves.channel.${c}`) })}
                    onClick={() => onChange({ ...s, channels: kanalTasi(s.channels, c, 1) })} />
                </li>
              ))}
            </ol>
            {mod === 'all' && <Note tone="info">{t('wizard.ch.allNote')}</Note>}
          </div>
        </div>
      )}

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

      {s.channels.includes('whatsapp') && (
        <div className="wz-chsec">
          <p className="wz-sub">{t('waves.channel.whatsapp')}</p>
          <Field label={t('wizard.ch.waTemplate')} htmlFor="wz-wat" hint={t('wizard.ch.waTemplateHint')}
            error={errors.waTemplateId ? t(`wizard.err.${errors.waTemplateId}`) : undefined}>
            <Select id="wz-wat" className="ui-input" value={s.waTemplateId ?? ''} disabled={!meta.waTemplates.length}
              onChange={(e) => onChange({ ...s, waTemplateId: e.target.value })}>
              {meta.waTemplates.map((x) => <option key={x.id} value={x.id}>{x.name}{x.isDefault ? ` (${t('wizard.ch.default')})` : ''}</option>)}
            </Select>
          </Field>
        </div>
      )}

      {s.channels.includes('email') && (
        <div className="wz-chsec">
          <p className="wz-sub">{t('waves.channel.email')}</p>
          <Field label={t('wizard.ch.emailTemplate')} htmlFor="wz-emt" hint={t('wizard.ch.emailTemplateHint')}>
            <Select id="wz-emt" className="ui-input" value={s.emailTemplateId ?? ''} onChange={(e) => onChange({ ...s, emailTemplateId: e.target.value })}>
              <option value="">{t('wizard.ch.emailBuiltIn')}</option>
              {meta.emailTemplates.map((x) => <option key={x.id} value={x.id}>{x.name}{x.isDefault ? ` (${t('wizard.ch.default')})` : ''}</option>)}
            </Select>
          </Field>
          <Note tone="info">{t('wizard.ch.emailNote')}</Note>
          <div>
            <Button variant="secondary" size="sm" icon={Send} loading={testPosta.isPending} disabled={!s.surveyId} onClick={() => testPosta.mutate()}>
              {t('wizard.ch.testEmail')}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
