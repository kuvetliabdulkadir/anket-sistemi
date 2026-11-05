// Gönderimler listesi: masaüstünde tablo, telefonda kart. Gönderim adı bağlantıdır
// (taslak → sihirbazda kaldığı yerden açılır, diğerleri → gönderim detayı).
import { Link } from 'react-router';
import type { WaveSummary } from '@anket/api';
import { formatDate, formatDateTime, useTranslation } from '@anket/i18n';
import { PrivacyBadge } from '@anket/ui';
import { Channels, Delivery, WaveParticipation, WaveStatusBadge } from '../cells';

const nf = new Intl.NumberFormat('tr-TR');

export const waveHref = (w: WaveSummary) => (w.status === 'draft' ? `/gonderimler/yeni?taslak=${w.id}` : `/gonderimler/${w.id}`);

/** Kısa tarih: bu yıl ise yıl yazılmaz */
function short(iso: string) {
  const sameYear = new Date(iso).getFullYear() === new Date().getFullYear();
  return formatDate(iso, sameYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
}

function Start({ w }: { w: WaveSummary }) {
  const { t } = useTranslation('panel');
  if (!w.startAt) return <span className="muted">{t('waves.notStarted')}</span>;
  // Planlıda saat de önemli
  const time = w.status === 'scheduled' ? ` ${formatDate(w.startAt, { hour: '2-digit', minute: '2-digit' })}` : '';
  return <span className="table__num wdate" title={formatDateTime(w.startAt)}>{short(w.startAt) + time}</span>;
}

function End({ w }: { w: WaveSummary }) {
  if (!w.endAt) return <span className="muted">—</span>;
  return <span className="table__num wdate" title={formatDateTime(w.endAt)}>{short(w.endAt)}</span>;
}

function Privacy({ w }: { w: WaveSummary }) {
  const { t } = useTranslation('panel');
  const anon = w.privacy === 'anonymous';
  return <PrivacyBadge anonymous={anon} label={t(`surveys.filter.${anon ? 'anonymous' : 'named'}`)} />;
}

function Title({ w }: { w: WaveSummary }) {
  return (
    <div className="table__main">
      <Link to={waveHref(w)} className="table__link">{w.name}</Link>
      {/* Ad anket adıyla başlıyorsa tekrar yazılmaz */}
      {!w.name.startsWith(w.surveyTitle) && <span className="table__sub">{w.surveyTitle}</span>}
    </div>
  );
}

export function WaveTable({ items }: { items: WaveSummary[] }) {
  const { t } = useTranslation('panel');
  const c = (k: string) => t(`waves.col.${k}`);
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th scope="col">{c('name')}</th>
            <th scope="col">{c('status')}</th>
            <th scope="col">{c('channels')}</th>
            <th scope="col" className="num">{c('recipients')}</th>
            <th scope="col">{c('delivery')}</th>
            <th scope="col">{c('participation')}</th>
            <th scope="col">{c('start')}</th>
            <th scope="col">{c('end')}</th>
          </tr>
        </thead>
        <tbody>
          {items.map((w) => (
            <tr key={w.id}>
              <td><Title w={w} /></td>
              <td>
                <div className="wstatus">
                  <WaveStatusBadge status={w.status} />
                  <Privacy w={w} />
                </div>
              </td>
              <td><Channels channels={w.channels} /></td>
              <td className="num table__num">{w.status === 'draft' ? '—' : nf.format(w.recipients)}</td>
              <td><Delivery w={w} /></td>
              <td><WaveParticipation w={w} /></td>
              <td><Start w={w} /></td>
              <td><End w={w} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function WaveCards({ items }: { items: WaveSummary[] }) {
  const { t } = useTranslation('panel');
  return (
    <ul className="scards">
      {items.map((w) => (
        <li key={w.id} className="scard">
          <div className="scard__head"><Title w={w} /></div>
          <div className="scard__badges">
            <WaveStatusBadge status={w.status} />
            <Privacy w={w} />
            <Channels channels={w.channels} />
          </div>
          <WaveParticipation w={w} />
          <dl className="wcard__facts">
            <div><dt>{t('waves.col.recipients')}</dt><dd className="table__num">{w.status === 'draft' ? '—' : nf.format(w.recipients)}</dd></div>
            <div><dt>{t('waves.col.delivery')}</dt><dd><Delivery w={w} /></dd></div>
            <div><dt>{t('waves.col.start')}</dt><dd><Start w={w} /></dd></div>
            <div><dt>{t('waves.col.end')}</dt><dd><End w={w} /></dd></div>
          </dl>
        </li>
      ))}
    </ul>
  );
}
