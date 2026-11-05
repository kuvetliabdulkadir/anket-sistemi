// Teslim hunisi: Kuyrukta → Gönderildi → İletildi (+ Başarısız), yatay çubuklar.
// Renkler: kuyruk --text-3, gönderildi --info, iletildi --success, başarısız --error (durum renkleri; yanında yazı var).
// Gönderiliyor durumunda veri 5 sn'de bir yenilenir (queries.ts).
import type { DeliveryStats, WaveStatus } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { DashCard } from '../../dashboard/DashCard';

const nf = new Intl.NumberFormat('tr-TR');
const ROWS: (keyof DeliveryStats)[] = ['queued', 'sent', 'delivered', 'failed'];

export function FunnelCard({ d, status, total }: { d: DeliveryStats; status: WaveStatus; total: number }) {
  const { t } = useTranslation('panel');
  return (
    <DashCard title={t('wave.funnel.title')} action={status === 'sending' ? <span className="muted small" role="status">{t('wave.funnel.live')}</span> : undefined}>
      <ul className="funnel">
        {ROWS.map((k) => {
          const pct = total ? (d[k] / total) * 100 : 0;
          return (
            <li key={k} className={`funnel__row funnel__row--${k}`}>
              <span className="funnel__label">{t(`wave.funnel.${k}`)}</span>
              <span className="funnel__track" aria-hidden="true"><span style={{ width: `${pct}%` }} /></span>
              <span className="funnel__value table__num">{nf.format(d[k])}</span>
            </li>
          );
        })}
      </ul>
      {status === 'stopped' && <p className="muted small">{t('wave.funnel.stoppedNote')}</p>}
    </DashCard>
  );
}
