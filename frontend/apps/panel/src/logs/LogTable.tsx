// Log listesi: masaüstünde tablo (Zaman · Kullanıcı · İşlem · Nesne · IP / cihaz (yalnız admin) · Sonuç), telefonda kart.
// Satıra tıklayınca ayrıntı çekmecesi açılır; işlem adı aynı zamanda klavyeyle erişilen düğmedir.
import { Lock } from 'lucide-react';
import type { AuditRow } from '@anket/api';
import { formatDate, useTranslation } from '@anket/i18n';
import { Badge } from '@anket/ui';

export const logTime = (iso: string) => formatDate(iso, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export function ResultBadge({ result }: { result: AuditRow['result'] }) {
  const { t } = useTranslation('admin');
  return <Badge tone={result === 'ok' ? 'success' : 'error'}>{t(`log.result.${result}`)}</Badge>;
}

/** İşlem adı (hassas işlemde kilit) + işlem türü */
function ActionCell({ r, onOpen }: { r: AuditRow; onOpen: () => void }) {
  const { t } = useTranslation('admin');
  return (
    <div className="table__main">
      <button type="button" className="table__link logrow__open" onClick={(e) => { e.stopPropagation(); onOpen(); }}>
        {r.category === 'sensitive' && <Lock size={13} aria-label={t('log.sensitiveTag')} />}
        {t(`audit.action.${r.action}`, { defaultValue: r.action })}
      </button>
      <span className="table__sub">{t(`audit.category.${r.category}`)}</span>
    </div>
  );
}

interface Props {
  items: AuditRow[];
  showIp: boolean;
  showUser: boolean;
  onOpen: (id: string) => void;
}

export function LogTable({ items, showIp, showUser, onOpen }: Props) {
  const { t } = useTranslation('admin');
  const c = (k: string) => t(`log.col.${k}`);
  return (
    <div className="table-wrap">
      <table className="table logtable">
        <thead>
          <tr>
            <th scope="col">{c('time')}</th>
            {showUser && <th scope="col">{c('user')}</th>}
            <th scope="col">{c('action')}</th>
            <th scope="col">{c('target')}</th>
            {showIp && <th scope="col">{c('ip')}</th>}
            <th scope="col">{c('result')}</th>
          </tr>
        </thead>
        <tbody>
          {items.map((r) => (
            <tr key={r.id} className="logrow" onClick={() => onOpen(r.id)}>
              <td className="wdate">{logTime(r.at)}</td>
              {showUser && <td>{r.userName || t('log.drawer.unknownUser')}</td>}
              <td><ActionCell r={r} onOpen={() => onOpen(r.id)} /></td>
              <td className="logtable__target">{r.target}</td>
              {showIp && (
                <td>
                  <div className="table__main">
                    <span className="table__num">{r.ip}</span>
                    <span className="table__sub">{r.device}</span>
                  </div>
                </td>
              )}
              <td><ResultBadge result={r.result} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Telefon: kart (zaman, kullanıcı, işlem) */
export function LogCards({ items, showUser, onOpen }: Omit<Props, 'showIp'>) {
  const { t } = useTranslation('admin');
  return (
    <ul className="logcards">
      {items.map((r) => (
        <li key={r.id}>
          <button type="button" className="ui-card logcard" onClick={() => onOpen(r.id)}>
            <span className="logcard__top">
              <strong>
                {r.category === 'sensitive' && <Lock size={13} aria-label={t('log.sensitiveTag')} />}
                {t(`audit.action.${r.action}`, { defaultValue: r.action })}
              </strong>
              {r.result === 'denied' && <ResultBadge result={r.result} />}
            </span>
            <span className="logcard__target">{r.target}</span>
            <span className="muted small">{showUser ? `${r.userName || t('log.drawer.unknownUser')} · ` : ''}{logTime(r.at)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
