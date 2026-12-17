// Liste hücreleri (tablo ve kart görünümü ortak kullanır): katılım, kilit, son gün, durum ipucu.
// Kilit kuralı (K16): eşik altındaki anonim ankette hiçbir sayı gösterilmez, yalnız kilit + "Kilitli".
import { Lock } from 'lucide-react';
import type { Category, SurveySummary } from '@anket/api';
import { formatDate, formatDateTime, formatRelative, useTranslation } from '@anket/i18n';
import { StatusBadge } from '../StatusBadge';

/** Kompakt kilit göstergesi (sayı yok) */
export function LockedTag() {
  const { t } = useTranslation('panel');
  return (
    <span className="locked-tag" title={t('surveys.lockedHint')}>
      <Lock size={14} aria-hidden="true" />
      {t('surveys.locked')}
      <span className="sr-only">. {t('surveys.lockedHint')}</span>
    </span>
  );
}

export function Participation({ s }: { s: Pick<SurveySummary, 'locked' | 'participation'> }) {
  const { t } = useTranslation('panel');
  if (s.locked) return <LockedTag />;
  if (!s.participation || s.participation.invited === 0) return <span className="muted">—</span>;
  const { invited, completed } = s.participation;
  const rate = Math.round((completed / invited) * 100);
  return (
    <div className="part" aria-label={t('surveys.participationLabel', { invited, completed })}>
      <span className="part__text" aria-hidden="true">{t('surveys.participation', { completed, invited, rate })}</span>
      <span className="part__bar" aria-hidden="true"><span style={{ width: `${rate}%` }} /></span>
    </div>
  );
}

/** Son gün: aktifte kalan süre (48 saatten azsa uyarı rengi), planlıda gönderim zamanı */
export function Deadline({ s }: { s: SurveySummary }) {
  const { t } = useTranslation('panel');
  if (s.status === 'scheduled' && s.scheduledAt) {
    return <span className="table__num">{t('surveys.scheduledFor', { date: formatDateTime(s.scheduledAt) })}</span>;
  }
  if (s.status === 'scheduled') return <span className="muted">{t('surveys.awaitingDispatch')}</span>;
  if (!s.deadline || s.status === 'draft') return <span className="muted">—</span>;
  const date = formatDate(s.deadline, { day: 'numeric', month: 'long' });
  if (s.status !== 'active') return <span className="table__num">{date}</span>;

  const hours = (Date.parse(s.deadline) - Date.now()) / 3600000;
  const left =
    hours < 1 ? t('surveys.endsToday')
    : hours < 48 ? t('surveys.hoursLeft', { count: Math.floor(hours) })
    : t('surveys.daysLeft', { count: Math.floor(hours / 24) });
  return (
    <span className="deadline">
      <span className="table__num">{date}</span>
      <span className={'deadline__left' + (hours < 48 ? ' is-soon' : '')}>{left}</span>
    </span>
  );
}

/** Durum rozeti + üzerine gelince anlamı */
export function StatusWithHint({ s }: { s: SurveySummary }) {
  const { t } = useTranslation('panel');
  const date = s.status === 'scheduled' ? s.scheduledAt : s.deadline;
  const hintKey = s.status === 'scheduled' && !s.scheduledAt ? 'published' : s.status;
  const hint = t(`surveys.statusHint.${hintKey}`, { date: date ? formatDateTime(date) : '' });
  return (
    <span title={hint}>
      <StatusBadge status={s.status} scheduledAt={s.scheduledAt} />
      <span className="sr-only">{hint}</span>
    </span>
  );
}

/** Ad altındaki satır: kategori + sürüm */
export function SubLine({ s, cat }: { s: SurveySummary; cat?: Category }) {
  const { t } = useTranslation('panel');
  if (!cat && s.version < 2) return null;
  return (
    <span className="table__sub">
      {cat && <><span className="cat-dot" style={{ background: cat.color }} aria-hidden="true" />{cat.name}</>}
      {cat && s.version > 1 && ' · '}
      {s.version > 1 && t('surveys.version', { n: s.version })}
    </span>
  );
}

export function Updated({ iso }: { iso: string }) {
  return <time className="table__num" dateTime={iso} title={formatDateTime(iso)}>{formatRelative(iso)}</time>;
}
