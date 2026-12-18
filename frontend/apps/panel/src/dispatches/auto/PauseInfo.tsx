// Kural neden, kim tarafından, ne zaman duraklatıldı: kural detayı ve "İşlemler ve anketler" kartı ortak kullanır.
import type { RulePause } from '@anket/api';
import { formatDateTime, useTranslation } from '@anket/i18n';

export function PauseInfo({ pause }: { pause: RulePause | null }) {
  const { t } = useTranslation('panel');
  const at = pause?.at ? formatDateTime(pause.at) : '—';
  const text =
    !pause?.reason ? t('auto.pause.unknown')
    : pause.reason === 'manual' ? (pause.by ? t('auto.pause.manual', { name: pause.by, at }) : t('auto.pause.manualNoName', { at }))
    : pause.reason === 'permission' ? t('auto.pause.permission', { at })
    : t('auto.pause.anonymous', { at });
  return <span className="pause-info">{text}</span>;
}
