// Soru sonucunu düz tabloya çevirir: "Tablo olarak gör", PNG indirme ve Excel çıktısı aynı tabloyu kullanır.
// "bars" PNG'de çizilecek değerdir (yüzde ya da ortalama); "stack" ölçek tiplerinde yığılmış bar parçalarıdır.
import type { QuestionData } from '@anket/api';
import { formatDate, type TFunction } from '@anket/i18n';

export interface ResultTable {
  head: string[];
  rows: string[][];
  bars: { label: string; value: number; max: number; text: string }[];
  stack?: { labels: string[]; rows: { label: string; counts: number[] }[] };
}

const nf = new Intl.NumberFormat('tr-TR');
const nf1 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
/** Sayı aralığı etiketi: ilk aralık "≤ 20", son "≥ 57", aradakiler "21–28" */
export const binLabel = (b: { from: number; to: number }, i: number, n: number, u = '') =>
  n === 1 ? `${b.from}–${b.to}${u}` : i === 0 ? `≤ ${b.to}${u}` : i === n - 1 ? `≥ ${b.from}${u}` : b.from === b.to ? `${b.from}${u}` : `${b.from}–${b.to}${u}`;
const pctOf = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);

export function tableOf(d: QuestionData, t: TFunction): ResultTable {
  const c = (k: string) => t(`reports.q.col.${k}`);
  switch (d.kind) {
    case 'choice':
      return {
        head: [c('option'), c('count'), c('pct')],
        rows: d.options.map((o) => [o.label, nf.format(o.count), `%${o.pct}`]),
        bars: d.options.map((o) => ({ label: o.label, value: o.pct, max: 100, text: `%${o.pct}` })),
      };
    case 'scale': {
      const total = d.counts.reduce((a, b) => a + b, 0);
      return {
        head: [c('value'), c('count'), c('pct')],
        rows: [...d.labels.map((l, i) => [`${i + 1} · ${l}`, nf.format(d.counts[i]), `%${pctOf(d.counts[i], total)}`]), [c('avg'), nf1.format(d.avg), ''], [c('sd'), nf1.format(d.sd), '']],
        bars: d.labels.map((l, i) => ({ label: l, value: pctOf(d.counts[i], total), max: 100, text: `%${pctOf(d.counts[i], total)}` })),
        stack: { labels: d.labels, rows: [{ label: '', counts: d.counts }] },
      };
    }
    case 'nps':
      return {
        head: [c('value'), c('count')],
        rows: [...d.dist.map((n, i) => [String(i), nf.format(n)]), [t('reports.q.nps.score'), String(d.score)], [t('reports.q.nps.promoters'), `%${d.promoters}`], [t('reports.q.nps.passives'), `%${d.passives}`], [t('reports.q.nps.detractors'), `%${d.detractors}`]],
        bars: d.dist.map((n, i) => ({ label: String(i), value: n, max: Math.max(...d.dist, 1), text: nf.format(n) })),
      };
    case 'matrix':
      return {
        head: [c('row'), ...d.labels, c('avg')],
        rows: d.rows.map((r) => [r.label, ...r.counts.map((n) => nf.format(n)), nf1.format(r.avg)]),
        bars: d.rows.map((r) => ({ label: r.label, value: r.avg, max: 5, text: nf1.format(r.avg) })),
        stack: { labels: d.labels, rows: d.rows.map((r) => ({ label: r.label, counts: r.counts })) },
      };
    case 'ranking': {
      const max = Math.max(...d.items.map((x) => x.avgRank), 1);
      return {
        head: [c('option'), c('avgRank'), c('firstPct')],
        rows: d.items.map((x) => [x.label, nf1.format(x.avgRank), `%${x.firstPct}`]),
        // Küçük sıra = önemli: bar uzunluğu ters çevrilir
        bars: d.items.map((x) => ({ label: x.label, value: max + 1 - x.avgRank, max, text: nf1.format(x.avgRank) })),
      };
    }
    case 'number': {
      const u = d.unit ? ` ${d.unit}` : '';
      return {
        head: [c('range'), c('count')],
        rows: [...d.bins.map((b, i) => [binLabel(b, i, d.bins.length, u), nf.format(b.count)]), [c('avg'), nf1.format(d.avg) + u], [c('median'), nf.format(d.median) + u]],
        bars: d.bins.map((b, i) => ({ label: binLabel(b, i, d.bins.length), value: b.count, max: Math.max(...d.bins.map((x) => x.count), 1), text: nf.format(b.count) })),
      };
    }
    case 'date':
      return {
        head: [c('month'), c('count')],
        rows: d.buckets.map((b) => [formatDate(b.month, { month: 'long', year: 'numeric' }), nf.format(b.count)]),
        bars: d.buckets.map((b) => ({ label: formatDate(b.month, { month: 'short', year: '2-digit' }), value: b.count, max: Math.max(...d.buckets.map((x) => x.count), 1), text: nf.format(b.count) })),
      };
    case 'text':
      return { head: [c('answers')], rows: [[nf.format(d.count)]], bars: [] };
  }
}
