// Adım 3 — Kanal (çok kanallı 27 Kasım): alanlar ortak ChannelFields bileşeninde (otomatik sihirbazla paylaşılır).
// Burada yalnız planlıya özgü parçalar geçilir: bitiş tarihi, anonimlik, SMS ile ulaşılacak kişi sayısı.
import type { AudiencePreview, Me, WizardMeta } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { ChannelFields } from './ChannelFields';
import type { WizardState } from './state';

interface Props {
  s: WizardState;
  meta: WizardMeta;
  me: Me;
  preview?: AudiencePreview;
  errors: Record<string, string>;
  onChange: (next: WizardState) => void;
}

export function StepChannel({ s, meta, me, preview, errors, onChange }: Props) {
  const { t } = useTranslation('panel');
  const sv = meta.surveys.find((x) => x.id === s.surveyId);
  const smsPeople = preview ? preview.total - preview.noPhone - preview.noSms : null;

  return (
    <section className="st-card" aria-labelledby="wz-h3">
      <h2 id="wz-h3" className="st-card__title">{t('wizard.step.channel')}</h2>
      <ChannelFields
        value={s}
        onChange={(p) => onChange({ ...s, ...p })}
        meta={meta}
        me={me}
        errors={errors}
        extra={{ surveyId: s.surveyId, surveyTitle: sv?.title ?? '', endAt: s.endAt, anonymous: s.privacy === 'anonymous', smsPeople }}
      />
    </section>
  );
}
