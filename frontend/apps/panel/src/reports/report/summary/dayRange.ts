// Gün / gün aralığı etiketi (Excel çıktısındaki günlük katılım tablosu kullanır).
// Anonim raporda eşik altı günler birleştirildiği için "13 Eki" ya da "13–15 Eki" biçiminde olabilir.
import { formatDate } from '@anket/i18n';

const day = (iso: string) => formatDate(iso, { day: 'numeric', month: 'short' });

/** "13 Eki" ya da birleşikse "13–15 Eki" */
export const rangeLabel = (from: string, to: string) => {
  if (from.slice(0, 10) === to.slice(0, 10)) return day(from);
  const sameMonth = from.slice(0, 7) === to.slice(0, 7);
  return sameMonth ? `${formatDate(from, { day: 'numeric' })}–${day(to)}` : `${day(from)} – ${day(to)}`;
};
