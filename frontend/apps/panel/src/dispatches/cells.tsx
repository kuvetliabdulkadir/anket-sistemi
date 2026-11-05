// Gönderim hücreleri (liste, detay ve Genel Bakış ortak): durum rozeti, kanal ikonları, teslim, katılım.
// Kilit kuralı (K16): sonuçlar eşik altındaysa katılım sayısı yok, yalnız "Kilitli".
import { Inbox, MessageCircle, MessageSquare } from 'lucide-react';
import type { Channel, WaveStatus, WaveSummary } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Badge, type Tone } from '@anket/ui';
import { LockedTag } from '../surveys/list/cells';

const nf = new Intl.NumberFormat('tr-TR');

const TONE: Record<WaveStatus, Tone> = {
  draft: 'neutral',
  scheduled: 'info',
  sending: 'warning',
  completed: 'success',
  stopped: 'neutral',
};

/** Gönderiliyor durumunda yanıp sönen nokta (hareket azaltılmışsa durağan) */
export function WaveStatusBadge({ status }: { status: WaveStatus }) {
  const { t } = useTranslation('panel');
  return (
    <Badge tone={TONE[status]}>
      {status === 'sending' && <span className="live-dot" aria-hidden="true" />}
      {t(`waves.status.${status}`)}
    </Badge>
  );
}

const CHANNEL_ICON = { sms: MessageSquare, portal: Inbox, whatsapp: MessageCircle } as const;

export function Channels({ channels }: { channels: Channel[] }) {
  const { t } = useTranslation('panel');
  return (
    <span className="wchannels">
      {channels.map((c) => {
        const Icon = CHANNEL_ICON[c];
        return (
          <span key={c} className="wchannels__item" title={t(`waves.channel.${c}`)}>
            <Icon size={15} aria-hidden="true" />
            <span className="sr-only">{t(`waves.channel.${c}`)}</span>
          </span>
        );
      })}
    </span>
  );
}

/** İletildi / başarısız: başlamamış gönderimde tire */
export function Delivery({ w }: { w: WaveSummary }) {
  const { t } = useTranslation('panel');
  if (w.status === 'draft' || w.status === 'scheduled') return <span className="muted">—</span>;
  return (
    <span className="wdelivery" aria-label={t('waves.deliveryLabel', { delivered: w.delivered, failed: w.failed })}>
      <span className="table__num" aria-hidden="true">{nf.format(w.delivered)}</span>
      <span className="muted" aria-hidden="true">/</span>
      <span className={'table__num' + (w.failed > 0 ? ' wdelivery__failed' : ' muted')} aria-hidden="true">{nf.format(w.failed)}</span>
    </span>
  );
}

export function WaveParticipation({ w }: { w: WaveSummary }) {
  const { t } = useTranslation('panel');
  if (w.locked) return <LockedTag />;
  if (w.completed === null || w.recipients === 0) return <span className="muted">—</span>;
  const rate = Math.round((w.completed / w.recipients) * 100);
  return (
    <div className="part" aria-label={t('surveys.participationLabel', { invited: w.recipients, completed: w.completed })}>
      <span className="part__text" aria-hidden="true">{t('surveys.participation', { completed: w.completed, invited: w.recipients, rate })}</span>
      <span className="part__bar" aria-hidden="true"><span style={{ width: `${rate}%` }} /></span>
    </div>
  );
}
