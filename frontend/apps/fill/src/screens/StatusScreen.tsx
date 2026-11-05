// Hata ve bilgi ekranları (tasarım F-05): süresi doldu, zaten doldurdun, geçersiz link,
// başka cihazda açık, başka cihaza taşındı, henüz başlamadı, kapatıldı, bağlantı, sunucu.
// Hepsi aynı kalıp: ikon + başlık + açıklama + (varsa) tek eylem + destek kodu.
import { type ComponentType } from 'react';
import { Ban, CalendarClock, CircleCheck, Hourglass, Link2Off, ServerCrash, Smartphone, WifiOff } from 'lucide-react';
import { formatDate, formatDateTime, useTranslation } from '@anket/i18n';
import { Layout } from '../components/Layout';

export type StatusKind =
  | 'expired' | 'completed' | 'invalid' | 'locked_elsewhere' | 'moved'
  | 'not_started' | 'closed' | 'network' | 'server'
  | 'portal_link'; // portaldan gelen kod kullanılmış veya süresi dolmuş

// Her durumun ikonu, rengi ve destek kodu ön eki
const META: Record<StatusKind, { icon: ComponentType<{ size?: number }>; tone: string; prefix: string }> = {
  expired: { icon: Hourglass, tone: 'warning', prefix: 'EXP' },
  completed: { icon: CircleCheck, tone: 'success', prefix: 'CMP' },
  invalid: { icon: Link2Off, tone: 'error', prefix: 'INV' },
  locked_elsewhere: { icon: Smartphone, tone: 'info', prefix: 'LCK' },
  moved: { icon: Smartphone, tone: 'info', prefix: 'MOV' },
  not_started: { icon: CalendarClock, tone: 'info', prefix: 'NST' },
  closed: { icon: Ban, tone: 'muted', prefix: 'CLS' },
  network: { icon: WifiOff, tone: 'warning', prefix: 'NET' },
  server: { icon: ServerCrash, tone: 'error', prefix: 'SRV' },
  portal_link: { icon: Link2Off, tone: 'warning', prefix: 'PRT' },
};

interface Props {
  kind: StatusKind;
  date?: string; // süresi dolduysa kapanış, başlamadıysa açılış tarihi
  fromPortal?: boolean;
  onRetry?: () => void; // bağlantı/sunucu hatası, başka cihaz
  onContinueHere?: () => void; // başka cihazda açık → bu cihazda devam
}

export function StatusScreen({ kind, date, fromPortal, onRetry, onContinueHere }: Props) {
  const { t } = useTranslation('fill');
  const meta = META[kind];
  const Icon = meta.icon;
  const dateText = date ? (kind === 'not_started' ? formatDateTime(date) : formatDate(date)) : '';

  return (
    <Layout>
      <div className="status">
        <div className={`status__icon tone-${meta.tone}`}>
          <Icon size={32} />
        </div>
        <h1 className="status__title">{t(`status.${kind}.title`)}</h1>
        <p className="status__text">{t(`status.${kind}.text`, { date: dateText })}</p>

        <div className="status__actions">
          {kind === 'locked_elsewhere' && onContinueHere && (
            <button type="button" className="btn btn--primary btn--lg" onClick={onContinueHere}>
              {t('status.continueHere')}
            </button>
          )}
          {onRetry && (kind === 'network' || kind === 'server' || kind === 'locked_elsewhere') && (
            <button type="button" className={'btn btn--lg ' + (kind === 'locked_elsewhere' ? 'btn--secondary' : 'btn--primary')} onClick={onRetry}>
              {t('status.tryAgain')}
            </button>
          )}
          {kind === 'completed' && fromPortal && (
            <a className="btn btn--secondary btn--lg" href="/">{t('thanks.backToPortal')}</a>
          )}
        </div>
      </div>
    </Layout>
  );
}
