// SMS mesajı (alanlar ortak MessageComposer'da): şablon seçici, düzenlenebilir metin, değişken ekleme, telefon balonunda canlı önizleme,
// karakter/SMS sayacı ve tahmini toplam SMS. Anonim ankette {ad} kullanılırsa bilgi notu (engel değil).
import type { MessageTemplate, PlaceholderList } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Note } from '../../components/formBits';
import type { KnownFn, PlaceholderChip } from '../../lib/placeholders';
import { sampleSms, smsInfo } from '../../lib/sms';
import { MessageComposer } from './MessageComposer';

interface Props {
  text: string;
  templateId: string;
  templates: MessageTemplate[];
  surveyTitle: string;
  endAt: string;
  anonymous: boolean;
  smsPeople: number | null; // SMS ile ulaşılacak kişi (önizleme yoksa null)
  error?: string;
  list: PlaceholderList; // örnek değerler
  vars: readonly PlaceholderChip[]; // eklenebilir değişkenler (otomatik kuralda olay alanları da var)
  isKnown: KnownFn;
  onChange: (patch: { smsText?: string; smsTemplateId?: string }) => void;
}

const nf = new Intl.NumberFormat('tr-TR');

export function SmsComposer({ text, templateId, templates, surveyTitle, endAt, anonymous, smsPeople, error, list, vars, isKnown, onChange }: Props) {
  const { t } = useTranslation('panel');
  const sample = sampleSms(text, surveyTitle, endAt, list);
  const info = smsInfo(sample);

  return (
    <div className="wz-sms">
      <div className="wz-sms__edit">
        <MessageComposer
          template={templates.length > 0 ? {
            id: 'wz-tpl',
            label: t('wizard.ch.template'),
            value: templateId,
            options: templates.filter((x) => x.kind === 'invite').map((x) => ({ id: x.id, label: x.name })),
            onChange: (id) => {
              const tpl = templates.find((x) => x.id === id);
              onChange({ smsTemplateId: id, ...(tpl ? { smsText: tpl.text } : {}) });
            },
          } : null}
          textId="wz-smstext"
          textLabel={t('wizard.ch.text')}
          text={text}
          maxLength={600}
          error={error}
          vars={vars}
          isKnown={isKnown}
          onText={(v) => onChange({ smsText: v })}
        />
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
