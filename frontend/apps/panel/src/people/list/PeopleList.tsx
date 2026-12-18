// Kişi listesi: masaüstünde seçimli tablo, telefonda kart (ad, tür, birim, telefonun son 4 hanesi).
// Ad bağlantıdır: kişi çekmecesini açar. Satır menüsü useRowMenu'dan gelir.
import type { PersonListItem } from '@anket/api';
import { formatUpdatedAt, useTranslation } from '@anket/i18n';
import { Menu, type MenuItem } from '../../surveys/editor/Menu';
import { PhoneCell, RoleBadges, SourceCell, StatusCell, YesNo } from './cells';

interface Props {
  items: PersonListItem[];
  canReveal: boolean;
  selected: Set<string>;
  onToggle: (id: string) => void;
  onToggleAll: (on: boolean) => void;
  onOpen: (id: string) => void;
  menu: (p: PersonListItem) => MenuItem[];
}

const name = (p: PersonListItem) => `${p.firstName} ${p.lastName}`;

function NameCell({ p, onOpen }: { p: PersonListItem; onOpen: (id: string) => void }) {
  return (
    <div className="table__main">
      <button type="button" className="table__link link-btn" onClick={() => onOpen(p.id)}>{name(p)}</button>
      {p.externalRef && <span className="table__sub">{p.externalRef}</span>}
    </div>
  );
}

export function PeopleTable({ items, canReveal, selected, onToggle, onToggleAll, onOpen, menu }: Props) {
  const { t } = useTranslation('panel');
  const c = (k: string) => t(`people.col.${k}`);
  const allOn = items.length > 0 && items.every((p) => selected.has(p.id));
  return (
    <div className="table-wrap people-table">
      <table className="table table--compact">
        <thead>
          <tr>
            <th scope="col" className="table__check">
              <input type="checkbox" aria-label={t('people.selectAll')} checked={allOn}
                ref={(el) => { if (el) el.indeterminate = !allOn && items.some((p) => selected.has(p.id)); }}
                onChange={(e) => onToggleAll(e.target.checked)} />
            </th>
            <th scope="col">{c('name')}</th>
            <th scope="col">{c('roles')}</th>
            <th scope="col">{c('unit')}</th>
            <th scope="col">{c('phone')}</th>
            <th scope="col">{c('sms')}</th>
            <th scope="col">{c('whatsapp')}</th>
            <th scope="col">{c('email')}</th>
            <th scope="col">{c('source')}</th>
            <th scope="col">{c('status')}</th>
            <th scope="col">{c('updated')}</th>
            <th scope="col"><span className="sr-only">{c('actions')}</span></th>
          </tr>
        </thead>
        <tbody>
          {items.map((p) => (
            <tr key={p.id} className={selected.has(p.id) ? 'is-selected' : undefined}>
              <td className="table__check"><input type="checkbox" aria-label={t('people.select', { name: name(p) })} checked={selected.has(p.id)} onChange={() => onToggle(p.id)} /></td>
              <td><NameCell p={p} onOpen={onOpen} /></td>
              <td><RoleBadges roles={p.roles} /></td>
              <td>{p.unitName}</td>
              <td><PhoneCell p={p} canReveal={canReveal} /></td>
              <td><YesNo on={p.smsOk} yes={t('people.smsYes')} no={t('people.smsNo')} /></td>
              <td><YesNo on={p.whatsappOk} yes={t('people.waYes')} no={t('people.waNo')} /></td>
              <td><YesNo on={p.emailOk} yes={t('people.emailYes')} no={t('people.emailNo')} /></td>
              <td><SourceCell p={p} /></td>
              <td><StatusCell active={p.active} /></td>
              <td className="table__num"><time dateTime={p.updatedAt}>{formatUpdatedAt(p.updatedAt)}</time></td>
              <td className="num"><Menu label={t('people.menu', { name: name(p) })} items={menu(p)} backLabel={t('surveys.actions.back')} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function PeopleCards({ items, onOpen, menu }: Pick<Props, 'items' | 'onOpen' | 'menu'>) {
  const { t } = useTranslation('panel');
  return (
    <ul className="scards">
      {items.map((p) => (
        <li key={p.id} className="scard">
          <div className="scard__head">
            <NameCell p={p} onOpen={onOpen} />
            <Menu label={t('people.menu', { name: name(p) })} items={menu(p)} backLabel={t('surveys.actions.back')} />
          </div>
          <div className="scard__badges"><RoleBadges roles={p.roles} />{!p.active && <StatusCell active={false} />}</div>
          <dl className="wcard__facts">
            <div><dt>{t('people.col.unit')}</dt><dd>{p.unitName}</dd></div>
            <div><dt>{t('people.col.phone')}</dt><dd className="table__num">{p.phoneMasked ?? t('people.noPhone')}</dd></div>
          </dl>
        </li>
      ))}
    </ul>
  );
}
