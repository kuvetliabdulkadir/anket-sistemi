// Soru tipine göre grafik (tasarım 7.5.2 tablosu): seçim → yatay bar, ölçek/matris → yığılmış bar,
// NPS → gösterge + dağılım, sıralama → ortalama sıra, sayı → histogram, tarih → aylık dağılım, metin → Yorumlar'a bağlantı.
import { useState } from 'react';
import { ArrowDownWideNarrow, MessageSquareText } from 'lucide-react';
import type { QuestionResult } from '@anket/api';
import { formatDate, useTranslation } from '@anket/i18n';
import { Button } from '@anket/ui';
import { useOtherTexts } from '../../queries';
import { Columns } from '../charts/Columns';
import { HBars } from '../charts/HBars';
import { StackBar } from '../charts/StackBar';
import { NpsChart } from './NpsChart';
import { binLabel } from './tableOf';

const nf = new Intl.NumberFormat('tr-TR');
const nf1 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

interface Props {
  q: QuestionResult;
  surveyId: string;
  waveId: string | null;
  onComments: (questionId: string) => void;
}

function OtherTexts({ surveyId, waveId, qid, count }: { surveyId: string; waveId: string | null; qid: string; count: number }) {
  const { t } = useTranslation('panel');
  const [open, setOpen] = useState(false);
  const { data, isLoading } = useOtherTexts(surveyId, qid, waveId, open);
  return (
    <div className="qother">
      <Button variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>{t(open ? 'reports.q.otherHide' : 'reports.q.otherShow', { count })}</Button>
      {open && (isLoading ? <p className="muted small">{t('loading')}</p> : (
        <ul className="qother__list">{data?.items.map((x, i) => <li key={i}>{x}</li>)}</ul>
      ))}
    </div>
  );
}

export function QuestionChart({ q, surveyId, waveId, onComments }: Props) {
  const { t } = useTranslation('panel');
  const [byAvg, setByAvg] = useState(false);
  const d = q.data!;
  switch (d.kind) {
    case 'choice':
      return (
        <>
          <HBars max={100} label={q.text} rows={d.options.map((o) => ({ id: o.id, label: o.label, value: o.pct, text: <><strong>%{o.pct}</strong> <span className="muted">({nf.format(o.count)})</span></> }))} />
          {d.multi && <p className="muted small">{t('reports.q.multiNote')}</p>}
          {d.otherCount > 0 && <OtherTexts surveyId={surveyId} waveId={waveId} qid={q.id} count={d.otherCount} />}
        </>
      );
    case 'scale':
      return (
        <>
          <StackBar labels={d.labels} rows={[{ id: q.id, counts: d.counts, aside: <span className="qavg">{t('reports.q.avgSd', { avg: nf1.format(d.avg), sd: nf1.format(d.sd) })}</span> }]} />
          {d.reverse && <p className="muted small">{t('reports.q.reverse')}</p>}
        </>
      );
    case 'nps':
      return <NpsChart d={d} />;
    case 'matrix': {
      const rows = byAvg ? [...d.rows].sort((a, b) => b.avg - a.avg) : d.rows;
      return (
        <>
          <Button variant="ghost" size="sm" icon={ArrowDownWideNarrow} aria-pressed={byAvg} onClick={() => setByAvg(!byAvg)} className="qsort">
            {t(byAvg ? 'reports.q.sortOriginal' : 'reports.q.sortAvg')}
          </Button>
          <StackBar labels={d.labels} rows={rows.map((r) => ({ id: r.id, label: r.label, counts: r.counts, aside: nf1.format(r.avg) }))} />
        </>
      );
    }
    case 'ranking': {
      const max = Math.max(...d.items.map((x) => x.avgRank), 1);
      return (
        <>
          <HBars max={max} label={q.text} rows={d.items.map((x) => ({
            id: x.id, label: x.label, value: max + 1 - x.avgRank, text: nf1.format(x.avgRank), sub: t('reports.q.firstPct', { pct: x.firstPct }),
          }))} />
          <p className="muted small">{t('reports.q.rankNote')}</p>
        </>
      );
    }
    case 'number': {
      const u = d.unit ? ` ${d.unit}` : '';
      return (
        <>
          <dl className="qstats">
            <div><dt>{t('reports.q.col.avg')}</dt><dd>{nf1.format(d.avg)}{u}</dd></div>
            <div><dt>{t('reports.q.col.median')}</dt><dd>{nf.format(d.median)}{u}</dd></div>
            <div><dt>{t('reports.q.low')}</dt><dd>{nf.format(d.low)}{u}</dd></div>
            <div><dt>{t('reports.q.high')}</dt><dd>{nf.format(d.high)}{u}</dd></div>
          </dl>
          <Columns label={q.text} items={d.bins.map((b, i) => ({ id: String(b.from), label: binLabel(b, i, d.bins.length), value: b.count }))} />
          <p className="muted small">{t('reports.q.trimmed')}</p>
        </>
      );
    }
    case 'date':
      return <Columns label={q.text} items={d.buckets.map((b) => ({ id: b.month, label: formatDate(b.month, { month: 'short', year: '2-digit' }), value: b.count }))} />;
    case 'text':
      return (
        <div className="qtext">
          <p>{t('reports.q.textCount', { count: d.count })}</p>
          <Button variant="secondary" size="sm" icon={MessageSquareText} onClick={() => onComments(q.id)}>{t('reports.q.toComments')}</Button>
        </div>
      );
  }
}
