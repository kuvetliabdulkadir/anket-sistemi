// SMS mesajı: şablon seçici, düzenlenebilir metin, değişken ekleme, telefon balonunda canlı önizleme,
// karakter/SMS sayacı ve tahmini toplam SMS. Anonim ankette {ad} kullanılırsa bilgi notu (engel değil).
import { Select } from '../../components/Select';
import { useRef } from 'react';
import type { MessageTemplate } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Field } from '@anket/ui';
import { Note } from '../../components/formBits';
import { sampleSms, smsInfo, SMS_VARS } from '../../lib/sms';

interface Props {
  text: string;
  templateId: string;
  templates: MessageTemplate[];
  surveyTitle: string;
  endAt: string;
  anonymous: boolean;
  smsPeople: number | null; // SMS ile ulaşılacak kişi (önizleme yoksa null)
  error?: string;
  vars?: readonly string[]; // eklenebilir değişkenler (otomatik kuralda ek değişkenler var)
  onChange: (patch: { smsText?: string; smsTemplateId?: string }) => void;
}

const nf = new Intl.NumberFormat('tr-TR');

export function SmsComposer({ text, templateId, templates, surveyTitle, endAt, anonymous, smsPeople, error, vars = SMS_VARS, onChange }: Props) {
  const { t } = useTranslation('panel');
  const area = useRef<HTMLTextAreaElement>(null);
  const sample = sampleSms(text, surveyTitle, endAt);
  const info = smsInfo(sample);

  /** Değişkeni imlecin olduğu yere ekler */
  function insert(v: string) {
    const el = area.current;
    const at = el ? el.selectionStart : text.length;
    onChange({ smsText: text.slice(0, at) + v + text.slice(el ? el.selectionEnd : at) });
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + v.length, at + v.length);
    });
  }

  return (
    <div className="wz-sms">
      <div className="wz-sms__edit">
        {templates.length > 0 && (
          <Field label={t('wizard.ch.template')} htmlFor="wz-tpl">
            <Select
              id="wz-tpl"
              className="ui-input"
              value={templateId}
              onChange={(e) => {
                const tpl = templates.find((x) => x.id === e.target.value);
                onChange({ smsTemplateId: e.target.value, ...(tpl ? { smsText: tpl.text } : {}) });
              }}
            >
              {templates.filter((x) => x.kind === 'invite').map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </Select>
          </Field>
        )}
        <Field label={t('wizard.ch.text')} htmlFor="wz-smstext" error={error ? t(`wizard.err.${error}`) : undefined}>
          <textarea id="wz-smstext" ref={area} className="ui-input wz-sms__area" rows={4} maxLength={600} value={text} onChange={(e) => onChange({ smsText: e.target.value })} />
        </Field>
        <div className="wz-vars" role="group" aria-label={t('wizard.ch.vars')}>
          <span className="muted small">{t('wizard.ch.vars')}</span>
          {vars.map((v) => (
            <button key={v} type="button" className="wz-var" onClick={() => insert(v)}>{v}</button>
          ))}
        </div>
        <p className="wz-counter small" aria-live="polite">
          {t(info.unicode ? 'wizard.ch.counterUnicode' : 'wizard.ch.counter', { chars: info.chars, count: info.segments })}
          {smsPeople !== null && info.segments > 0 && (
            <> · {t('wizard.ch.total', { total: nf.format(smsPeople * info.segments), people: nf.format(smsPeople) })}</>
          )}
        </p>
        {anonymous && text.includes('{ad}') && <Note>{t('wizard.ch.nameNote')}</Note>}
      </div>

      <figure className="wz-phone" aria-label={t('wizard.ch.previewLabel')}>
        <figcaption className="muted small">{t('wizard.ch.preview')}</figcaption>
        <div className="wz-phone__bubble">{sample || <span className="muted">{t('wizard.ch.emptyPreview')}</span>}</div>
      </figure>
    </div>
  );
}
