// Aksiyon listesi: geniş ekranda tablo, dar ekranda kart. Satıra tıklayınca detay çekmecesi açılır.
import type { ActionRow } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { DueDate, PriorityText, StateBadge } from './cells';

interface Props {
  items: ActionRow[];
  selected: string | null;
  onOpen: (id: string) => void;
}

export function ActionTable({ items, selected, onOpen }: Props) {
  const { t } = useTranslation('panel');
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th scope="col">{t('act.col.title')}</th>
            <th scope="col">{t('act.col.state')}</th>
            <th scope="col">{t('act.col.owner')}</th>
            <th scope="col">{t('act.col.due')}</th>
            <th scope="col">{t('act.col.priority')}</th>
          </tr>
        </thead>
        <tbody>
          {items.map((x) => (
            <tr key={x.id} className={selected === x.id ? 'is-selected' : undefined}>
              <td>
                <div className="table__main">
                  <button type="button" className="table__link link-btn" onClick={() => onOpen(x.id)}>{x.title}</button>
                  <span className="table__sub">
                    {[x.unit?.name ?? t('act.companyWide'), x.survey?.title].filter(Boolean).join(' · ')}
                  </span>
                </div>
              </td>
              <td><StateBadge state={x.state} /></td>
              <td>{x.owner.name}</td>
              <td className="table__num"><DueDate dueOn={x.dueOn} overdue={x.overdue} /></td>
              <td><PriorityText p={x.priority} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ActionCards({ items, onOpen }: Omit<Props, 'selected'>) {
  const { t } = useTranslation('panel');
  return (
    <ul className="scards">
      {items.map((x) => (
        <li key={x.id} className="scard">
          <div className="scard__head">
            <button type="button" className="table__link link-btn" onClick={() => onOpen(x.id)}>{x.title}</button>
          </div>
          <div className="scard__badges">
            <StateBadge state={x.state} />
            <PriorityText p={x.priority} />
          </div>
          <dl className="wcard__facts">
            <div><dt>{t('act.col.owner')}</dt><dd>{x.owner.name}</dd></div>
            <div><dt>{t('act.col.due')}</dt><dd><DueDate dueOn={x.dueOn} overdue={x.overdue} /></dd></div>
            <div><dt>{t('act.col.unit')}</dt><dd>{x.unit?.name ?? t('act.companyWide')}</dd></div>
          </dl>
        </li>
      ))}
    </ul>
  );
}
