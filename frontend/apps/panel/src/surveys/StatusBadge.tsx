// Anket durum rozeti: Taslak / Planlı / Aktif / Bitti / Arşiv.
import type { SurveyStatus } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Badge, type Tone } from '@anket/ui';

const TONE: Record<SurveyStatus, Tone> = {
  draft: 'neutral',
  scheduled: 'info',
  active: 'success',
  finished: 'primary',
  archived: 'neutral',
};

export function StatusBadge({ status }: { status: SurveyStatus }) {
  const { t } = useTranslation('panel');
  return <Badge tone={TONE[status]}>{t(`surveyStatus.${status}`)}</Badge>;
}
