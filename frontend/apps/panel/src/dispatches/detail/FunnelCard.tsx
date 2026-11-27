// Teslim hunisi: Kuyrukta → Gönderildi → İletildi (+ Başarısız), yatay çubuklar.
// Renkler: kuyruk --text-3, gönderildi --info, iletildi --success, başarısız --error (durum renkleri; yanında yazı var).
// Gönderiliyor durumunda veri 5 sn'de bir yenilenir (queries.ts).
import type { Channel, DeliveryStats, WaveStatus } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { DashCard } from '../../dashboard/DashCard';

const nf = new Intl.NumberFormat('tr-TR');
const ROWS: (keyof DeliveryStats)[] = ['queued', 'sent', 'delivered', 'failed'];

interface Props {
  d: DeliveryStats;
  status: WaveStatus;
  total: number;
  /** Çok kanallı: birden fazla kanal varsa altta kanal başına tablo */
  channels?: ({ channel: Channel } & DeliveryStats)[];
  sendMode?: 'sequential' | 'all';
}

export function FunnelCard({ d, status, total, channels, sendMode }: Props) {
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
      {channels && channels.length > 1 && (
        <div className="funnel__channels">
          <p className="muted small">{t(sendMode === 'all' ? 'wave.funnel.byChannelAll' : 'wave.funnel.byChannelSeq')}</p>
          <table className="table table--compact">
            <thead>
              <tr>
                <th scope="col">{t('wave.funnel.channel')}</th>
                {ROWS.map((k) => <th key={k} scope="col" className="num">{t(`wave.funnel.${k}`)}</th>)}
              </tr>
            </thead>
            <tbody>
              {channels.map((c) => (
                <tr key={c.channel}>
                  <th scope="row">{t(`waves.channel.${c.channel}`)}</th>
                  {ROWS.map((k) => <td key={k} className="num table__num">{nf.format(c[k])}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </DashCard>
  );
}
