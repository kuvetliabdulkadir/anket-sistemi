// Katılım kartı: "34/50 tamamladı · %68" + ilerleme çubuğu + ilerleme özeti (Gönderildi/Tamamladı/Kalan).
// Kilit kuralı (K16): anonim gönderimde sonuçlar kilitliyken sayı ve oran YOK, yalnız eşik bilgisi.
import { Lock } from 'lucide-react';
import type { WaveDetail } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { DashCard } from '../../dashboard/DashCard';

const nf = new Intl.NumberFormat('tr-TR');

export function ParticipationCard({ w }: { w: WaveDetail }) {
  const { t } = useTranslation('panel');

  if (w.status === 'scheduled') {
    return <DashCard title={t('wave.part.title')}><p className="muted dcard__empty">{t('wave.part.notStarted')}</p></DashCard>;
  }
  if (w.locked || w.completed === null) {
    return (
      <DashCard title={t('wave.part.title')}>
        <p className="wave-locked"><Lock size={16} aria-hidden="true" />{t('wave.part.locked', { count: w.threshold })}</p>
      </DashCard>
    );
  }

  const rate = w.recipients ? Math.round((w.completed / w.recipients) * 100) : 0;
  const waiting = Math.max(w.recipients - w.completed, 0); // henüz tamamlamayan kişi
  const stats = [
    { k: 'sent', v: w.recipients },
    { k: 'done', v: w.completed },
    { k: 'waiting', v: waiting },
  ];

  return (
    <DashCard title={t('wave.part.title')}>
      <p className="wave-part">
        <strong className="table__num">{t('wave.part.value', { completed: nf.format(w.completed), total: nf.format(w.recipients) })}</strong>
        <span className="muted">%{rate}</span>
      </p>
      <span className="part__bar" aria-hidden="true"><span style={{ width: `${rate}%` }} /></span>
      <dl className="part-stats">
        {stats.map((s) => (
          <div key={s.k}>
            <dt>{t(`wave.part.${s.k}`)}</dt>
            <dd className="table__num">{nf.format(s.v)}</dd>
          </div>
        ))}
      </dl>
      {w.privacy === 'anonymous' && <p className="muted small">{t('wave.part.anonNote')}</p>}
    </DashCard>
  );
}
