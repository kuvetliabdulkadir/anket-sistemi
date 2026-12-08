// "Son gönderimler" kartı: tarih, anket, kişi, iletildi, başarısız (dönem seçicisine göre süzülür).
// Satır gönderim detayına, başarısız sayısı gönderimin başarısız listesine (#basarisiz) gider.
import { Link } from 'react-router';
import type { DashPeriod } from '@anket/api';
import { formatDate, useTranslation } from '@anket/i18n';
import { DashCard } from './DashCard';
import { useRecentWaves } from './queries';

const nf = new Intl.NumberFormat('tr-TR');

export function RecentWavesCard({ period }: { period: DashPeriod }) {
  const { t } = useTranslation('panel');
  const { data = [], isLoading, isError, refetch } = useRecentWaves(period);

  return (
    <DashCard title={t('dash.waves.title')} loading={isLoading} error={isError} onRetry={refetch}>
      {data.length === 0 ? (
        <p className="muted dcard__empty">{t('dash.waves.empty')}</p>
      ) : (
        <div className="dwaves">
          <table className="table table--compact">
            <thead>
              <tr>
                <th scope="col">{t('dash.waves.date')}</th>
                <th scope="col">{t('dash.waves.survey')}</th>
                <th scope="col" className="num dwaves__opt">{t('dash.waves.recipients')}</th>
                <th scope="col" className="num">{t('dash.waves.delivered')}</th>
                <th scope="col" className="num">{t('dash.waves.failed')}</th>
              </tr>
            </thead>
            <tbody>
              {data.map((w) => (
                <tr key={w.id}>
                  <td className="table__num">{formatDate(w.sentAt, { day: 'numeric', month: 'short' })}</td>
                  <td><Link to={`/gonderimler/${w.id}`} className="table__link">{w.surveyTitle}</Link></td>
                  <td className="table__num num dwaves__opt">{nf.format(w.recipients)}</td>
                  <td className="table__num num">{nf.format(w.delivered)}</td>
                  <td className="num">
                    {w.failed > 0 ? (
                      <Link
                        to={`/gonderimler/${w.id}#basarisiz`}
                        className="link-btn dwaves__failed"
                        aria-label={t('dash.waves.failedLink', { count: w.failed })}
                      >
                        {nf.format(w.failed)}
                      </Link>
                    ) : (
                      <span className="table__num">0</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </DashCard>
  );
}
