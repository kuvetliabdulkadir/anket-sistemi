// Gönderim karşılaştırması (24 Kasım, A4): elle yapılmış son 6 gönderim yan yana — katılım oranı
// çubuğu ve ortalama puan. Yılda birkaç anket yapan kurumda haftalık çizgi yerine "geçen sefere göre
// ne değişti" sorusunu cevaplar. Eşik altındaki anonim gönderimde puan gösterilmez.
import { Link } from 'react-router';
import { BarChart3 } from 'lucide-react';
import type { WaveCompare } from '@anket/api';
import { formatDate, useTranslation } from '@anket/i18n';
import { EmptyState } from '@anket/ui';

const nf = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 });

export function CompareView({ rows }: { rows: WaveCompare[] }) {
  const { t } = useTranslation('panel');
  if (!rows.length) return <EmptyState icon={BarChart3} title={t('dash.trend.compareEmpty')} />;
  return (
    <ul className="wcmp">
      {rows.map((w) => (
        <li key={w.id} className="wcmp__row">
          <div className="wcmp__head">
            <Link to={`/gonderimler/${w.id}`} className="table__link wcmp__title">{w.surveyTitle}</Link>
            <span className="muted small">{formatDate(w.sentAt, { day: 'numeric', month: 'short', year: 'numeric' })}</span>
          </div>
          <div className="wcmp__vals">
            <div className="wcmp__bar" aria-hidden="true">
              <span style={{ width: `${w.rate ?? 0}%` }} />
            </div>
            <span className="wcmp__rate">
              {w.rate === null ? t('dash.trend.noInvite') : t('dash.trend.compareRate', { rate: w.rate, completed: nf.format(w.completed), sent: nf.format(w.sent) })}
            </span>
            <span className="wcmp__score">
              {w.score !== null
                ? t('dash.trend.compareScore', { score: nf.format(w.score) })
                : <span className="muted">{w.lowSample ? t('dash.trend.compareLow') : '—'}</span>}
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}
