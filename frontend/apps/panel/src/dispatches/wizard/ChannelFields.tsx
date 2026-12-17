// Kanal ve mesaj alanları (planlı + otomatik sihirbaz ortak): kanal kartları, sıra/mod, SMS / WhatsApp / e-posta şablonu.
// State'ten bağımsız: değer props'la gelir, değişiklik onChange(patch) ile döner.
import type { ComponentType } from 'react';
import { useMutation } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Mail, MessageCircle, MessageSquare, RotateCcw, Send } from 'lucide-react';
import { ApiError, wizardApi, type Channel, type ChannelTemplate, type Me, type WizardMeta } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Badge, Button } from '@anket/ui';
import { Note } from '../../components/formBits';
import { usePlaceholders } from '../../lib/placeholders';
import { sampleSms, sampleWhatsapp } from '../../lib/sms';
import { useToast } from '../../toast';
import { MessageComposer } from './MessageComposer';
import { SmsComposer } from './SmsComposer';
import { EMAIL_BODY_MAX, EMAIL_SUBJECT_MAX, KANAL_SIRASI, emailEdit, kanalDurumlari, kanalEkle, kanalTasi } from './state';

export interface ChannelValue {
  channels: Channel[];
  sendMode?: 'sequential' | 'all';
  smsTemplateId: string;
  smsText: string;
  waTemplateId?: string | null;
  emailTemplateId?: string | null;
  /** Elle değiştirilmiş e-posta metni; ikisi birlikte dolu/null (null = şablon) */
  emailSubject?: string | null;
  emailBody?: string | null;
}

/** Değişiklik yaması: şablon alanları yalnız dolu değerle gelir (null yalnız gelen değerde olabilir) */
export type ChannelPatch = Partial<Omit<ChannelValue, 'waTemplateId' | 'emailTemplateId'>> & { waTemplateId?: string; emailTemplateId?: string };

/** Kullanıma özgü parçalar: SMS önizlemesi, test e-postası için anket */
export interface ChannelExtra {
  surveyId: string | null;
  surveyTitle: string;
  endAt: string;
  anonymous: boolean;
  smsPeople: number | null;
  /** Olay alanları değişken olarak sunulsun mu (yalnız otomatik kuralda olay var) */
  events?: boolean;
}

interface Props {
  value: ChannelValue;
  onChange: (patch: ChannelPatch) => void;
  meta: WizardMeta;
  me: Me;
  errors: Record<string, string>;
  extra: ChannelExtra;
}

const ICONS: Record<Channel, ComponentType<{ size?: number }>> = { sms: MessageSquare, whatsapp: MessageCircle, email: Mail };

export function ChannelFields({ value: s, onChange, meta, me, errors, extra }: Props) {
  const { t } = useTranslation('panel');
  const toast = useToast();
  const ph = usePlaceholders();
  const vars = ph.chips(!!extra.events);
  // Kanal kullanılabilir mi; değilse sebebi (yetki / sağlayıcı ayarı)
  const durum = kanalDurumlari(meta, me);
  const flip = (c: Channel) =>
    onChange({ channels: s.channels.includes(c) ? s.channels.filter((x) => x !== c) : kanalEkle(s.channels, c) });
  const coklu = s.channels.length > 1;
  const mod = s.sendMode ?? 'sequential';

  // Seçili şablon + (varsa) bu gönderim için elle değiştirilmiş e-posta metni
  const waTpl = meta.waTemplates.find((x) => x.id === s.waTemplateId);
  // Şablon seçilmemişse yerleşik metin gösterilir (sunucu da onu gönderir); düzenlenirse özel metin olur
  const emailTpl = meta.emailTemplates.find((x) => x.id === s.emailTemplateId) ?? (s.emailTemplateId ? undefined : meta.builtin?.email);
  const mailEdited = s.emailSubject != null || s.emailBody != null;
  const mailSubject = s.emailSubject ?? emailTpl?.subject ?? '';
  const mailBody = s.emailBody ?? emailTpl?.body ?? '';
  const tplOptions = (list: ChannelTemplate[]) =>
    list.map((x) => ({ id: x.id, label: x.name + (x.isDefault ? ` (${t('wizard.ch.default')})` : '') }));

  const testPosta = useMutation({
    // Ekrandaki (düzenlenmiş) metin test edilir
    mutationFn: () =>
      wizardApi.sendTestEmail({
        surveyId: extra.surveyId!, emailTemplateId: s.emailTemplateId || null,
        emailSubject: s.emailSubject ?? null, emailBody: s.emailBody ?? null,
      }),
    onSuccess: () => toast(t('wizard.ch.testEmailSent')),
    onError: (e) => toast(e instanceof ApiError && e.code === 'RATE_LIMITED' ? t('wizard.ch.testLimit') : t('surveys.toast.error')),
  });

  const card = (c: Channel) => {
    const Icon = ICONS[c];
    const on = s.channels.includes(c);
    const ok = durum[c] === 'ok';
    return (
      <label key={c} className={'wz-chcard' + (on ? ' is-on' : '') + (!ok ? ' is-off' : '')}>
        {/* Kullanılamayan kanal görünür ama seçilemez; önceden seçiliyse kaldırılabilir */}
        <input type="checkbox" checked={on} disabled={!ok && !on} onChange={() => flip(c)} />
        <Icon size={18} />
        <span className="wz-chcard__body">
          <span className="wz-chcard__title">
            {t(`waves.channel.${c}`)}
            {durum[c] === 'provider' && <Badge>{t('wizard.ch.notSet')}</Badge>}
          </span>
          <span className="muted small">{ok ? t(`wizard.ch.${c}Text`) : t(`wizard.ch.${durum[c]}Text`)}</span>
        </span>
      </label>
    );
  };

  return (
    <>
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
                <input type="radio" name="wz-mode" checked={mod === m} onChange={() => onChange({ sendMode: m })} />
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
                    onClick={() => onChange({ channels: kanalTasi(s.channels, c, -1) })} />
                  <Button variant="ghost" size="sm" icon={ArrowDown} disabled={i === s.channels.length - 1} aria-label={t('wizard.ch.down', { name: t(`waves.channel.${c}`) })}
                    onClick={() => onChange({ channels: kanalTasi(s.channels, c, 1) })} />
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
          surveyTitle={extra.surveyTitle}
          endAt={extra.endAt}
          anonymous={extra.anonymous}
          smsPeople={extra.smsPeople}
          error={errors.smsText}
          list={ph.list}
          vars={vars}
          isKnown={ph.isKnown}
          onChange={(p) => onChange(p)}
        />
      )}

      {s.channels.includes('whatsapp') && (
        <div className="wz-chsec">
          <p className="wz-sub">{t('waves.channel.whatsapp')}</p>
          {/* Onaylı metin Meta'da kayıtlı: yalnız örnek değerlerle doldurulmuş önizleme, değiştirilemez */}
          <MessageComposer
            template={{
              id: 'wz-wat', label: t('wizard.ch.waTemplate'), hint: t('wizard.ch.waTemplateHint'), value: s.waTemplateId ?? '',
              options: tplOptions(meta.waTemplates), disabled: !meta.waTemplates.length, error: errors.waTemplateId,
              onChange: (id) => onChange({ waTemplateId: id }),
            }}
            textId="wz-watext"
            textLabel={t('wizard.ch.waText')}
            text={waTpl ? sampleWhatsapp(waTpl.body, extra.surveyTitle, extra.endAt, ph.list) : ''}
            maxLength={1024}
            readOnly
          />
          <Note tone="info">{t('wizard.ch.waNote')}</Note>
        </div>
      )}

      {s.channels.includes('email') && (
        <div className="wz-chsec">
          <p className="wz-sub">{t('waves.channel.email')}</p>
          <MessageComposer
            template={{
              id: 'wz-emt', label: t('wizard.ch.emailTemplate'), hint: t('wizard.ch.emailTemplateHint'), value: s.emailTemplateId ?? '',
              options: tplOptions(meta.emailTemplates), emptyLabel: t('wizard.ch.emailBuiltIn'),
              onChange: (id) => onChange({ emailTemplateId: id, emailSubject: null, emailBody: null }),
            }}
            subject={{
              id: 'wz-emsub', label: t('wizard.ch.emailSubject'), value: mailSubject, max: EMAIL_SUBJECT_MAX, error: errors.emailSubject,
              onChange: (v) => onChange(emailEdit(emailTpl, v, mailBody)),
            }}
            textId="wz-embody"
            textLabel={t('wizard.ch.emailBody')}
            text={mailBody}
            maxLength={EMAIL_BODY_MAX}
            rows={8}
            error={errors.emailBody}
            vars={vars}
            isKnown={ph.isKnown}
            onText={(v) => onChange(emailEdit(emailTpl, mailSubject, v))}
          >
            {mailEdited && (
              <div>
                <Button variant="ghost" size="sm" icon={RotateCcw} onClick={() => onChange({ emailSubject: null, emailBody: null })}>
                  {t('wizard.ch.emailReset')}
                </Button>
              </div>
            )}
          </MessageComposer>
          {/* SMS'teki gibi örnek değerlerle doldurulmuş önizleme */}
          <figure className="wz-phone" aria-label={t('wizard.ch.emailPreviewLabel')}>
            <figcaption className="muted small">{t('wizard.ch.preview')}</figcaption>
            <div className="wz-phone__bubble">
              <strong>{sampleSms(mailSubject, extra.surveyTitle, extra.endAt, ph.list)}</strong>
              {'\n\n'}
              {sampleSms(mailBody, extra.surveyTitle, extra.endAt, ph.list) || <span className="muted">{t('wizard.ch.emptyPreview')}</span>}
            </div>
          </figure>
          <Note tone="info">{t('wizard.ch.emailNote')}</Note>
          <div>
            <Button variant="secondary" size="sm" icon={Send} loading={testPosta.isPending} disabled={!extra.surveyId} onClick={() => testPosta.mutate()}>
              {t('wizard.ch.testEmail')}
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
