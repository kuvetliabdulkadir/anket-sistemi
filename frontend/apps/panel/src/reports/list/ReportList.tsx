// Raporlar listesi: masaüstünde tablo, telefonda kart. Kilitli raporda sayı yok, yalnız kilit + "Kilitli" (K16).
import { Link } from 'react-router';
import { BarChart3, LockOpen } from 'lucide-react';
import type { Category, ReportListItem } from '@anket/api';
import { formatDate, formatDateTime, useTranslation } from '@anket/i18n';
import { PrivacyBadge } from '@anket/ui';
import { StatusBadge } from '../../surveys/StatusBadge';
import { LockedTag, Participation } from '../../surveys/list/cells';

const short = (iso: string) => {
  const same = new Date(iso).getFullYear() === new Date().getFullYear();
  return formatDate(iso, same ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
};

function Period({ r }: { r: ReportListItem }) {
  if (!r.start) return <span className="muted">—</span>;
  return <span className="table__num wdate">{short(r.start)}{r.end ? ` – ${short(r.end)}` : ''}</span>;
}

/** Kilitliyken kilit yalnız "Sonuçlar" sütununda görünür; katılımda sayı yok (K16) */
const Part = ({ r }: { r: ReportListItem }) => (r.locked ? <span className="muted">—</span> : <Participation s={r} />);

function Result({ r }: { r: ReportListItem }) {
  const { t } = useTranslation('panel');
  if (r.locked) return <LockedTag />;
  return <span className="open-tag"><LockOpen size={14} aria-hidden="true" />{t('reports.open')}</span>;
}

function Updated({ r }: { r: ReportListItem }) {
  if (!r.updatedAt || r.locked) return <span className="muted">—</span>;
  return <span className="table__num wdate" title={formatDateTime(r.updatedAt)}>{short(r.updatedAt)}</span>;
}

function Title({ r, cats }: { r: ReportListItem; cats: Category[] }) {
  const { t } = useTranslation('panel');
  const cat = cats.find((c) => c.id === r.categoryId);
  return (
    <div className="table__main">
      <Link to={`/raporlar/${r.surveyId}`} className="table__link">{r.title}</Link>
      <span className="table__sub">
        {cat?.name ?? t('surveyDetail.noCategory')}
        {r.waveCount > 1 && ` · ${t('reports.waves', { count: r.waveCount })}`}
      </span>
    </div>
  );
}

const Privacy = ({ r }: { r: ReportListItem }) => {
  const { t } = useTranslation('panel');
  const anon = r.privacy === 'anonymous';
  return <PrivacyBadge anonymous={anon} label={t(`surveys.filter.${anon ? 'anonymous' : 'named'}`)} />;
};

const OpenLink = ({ r }: { r: ReportListItem }) => {
  const { t } = useTranslation('panel');
  return (
    <Link to={`/raporlar/${r.surveyId}`} className="ui-btn ui-btn--secondary ui-btn--sm" aria-label={t('reports.openFor', { title: r.title })}>
      <BarChart3 size={14} aria-hidden="true" />{t('reports.openReport')}
    </Link>
  );
};

export function ReportTable({ items, cats }: { items: ReportListItem[]; cats: Category[] }) {
  const { t } = useTranslation('panel');
  const c = (k: string) => t(`reports.col.${k}`);
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th scope="col">{c('survey')}</th>
            <th scope="col">{c('status')}</th>
            <th scope="col">{c('period')}</th>
            <th scope="col">{c('participation')}</th>
            <th scope="col">{c('result')}</th>
            <th scope="col">{c('updated')}</th>
            <th scope="col"><span className="sr-only">{c('open')}</span></th>
          </tr>
        </thead>
        <tbody>
          {items.map((r) => (
            <tr key={r.surveyId}>
              <td><Title r={r} cats={cats} /></td>
              <td><div className="wstatus"><StatusBadge status={r.status} /><Privacy r={r} /></div></td>
              <td><Period r={r} /></td>
              <td><Part r={r} /></td>
              <td><Result r={r} /></td>
              <td><Updated r={r} /></td>
              <td className="num"><OpenLink r={r} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ReportCards({ items, cats }: { items: ReportListItem[]; cats: Category[] }) {
  const { t } = useTranslation('panel');
  return (
    <ul className="scards">
      {items.map((r) => (
        <li key={r.surveyId} className="scard">
          <div className="scard__head"><Title r={r} cats={cats} /></div>
          <div className="scard__badges"><StatusBadge status={r.status} /><Privacy r={r} /><Result r={r} /></div>
          <Part r={r} />
          <dl className="wcard__facts">
            <div><dt>{t('reports.col.period')}</dt><dd><Period r={r} /></dd></div>
            <div><dt>{t('reports.col.updated')}</dt><dd><Updated r={r} /></dd></div>
          </dl>
          <OpenLink r={r} />
        </li>
      ))}
    </ul>
  );
}
