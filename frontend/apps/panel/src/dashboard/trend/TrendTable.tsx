// "Tablo olarak gör": grafiğin aynı verisi tablo halinde (ekran okuyucu ve renk ayırt edemeyenler için).
import type { TrendPoint, TrendUnit } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { longLabel } from './format';

const nf = new Intl.NumberFormat('tr-TR');

export function TrendTable({ points, unit }: { points: TrendPoint[]; unit: TrendUnit }) {
  const { t } = useTranslation('panel');
  return (
    <div className="table-wrap trend__table">
      <table className="table">
        <caption className="sr-only">{t('dash.trend.title')}</caption>
        <thead>
          <tr>
            <th scope="col">{t('dash.trend.colPeriod')}</th>
            <th scope="col" className="num">{t('dash.trend.sent')}</th>
            <th scope="col" className="num">{t('dash.trend.completed')}</th>
            <th scope="col" className="num">{t('dash.trend.rate')}</th>
          </tr>
        </thead>
        <tbody>
          {[...points].reverse().map((p) => (
            <tr key={p.start}>
              <th scope="row">{longLabel(p.start, unit)}</th>
              <td className="table__num num">{nf.format(p.sent)}</td>
              <td className="table__num num">{nf.format(p.completed)}</td>
              <td className="table__num num">{p.rate === null ? '—' : `%${p.rate}`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
