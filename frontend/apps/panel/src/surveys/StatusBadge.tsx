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

// scheduledAt verilip null ise anket yayında ama planlı gönderimi yok: "Yayında" yazılır
export function StatusBadge({ status, scheduledAt }: { status: SurveyStatus; scheduledAt?: string | null }) {
  const { t } = useTranslation('panel');
  const key = status === 'scheduled' && scheduledAt === null ? 'published' : status;
  return <Badge tone={TONE[status]}>{t(`surveyStatus.${key}`)}</Badge>;
}
