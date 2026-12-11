// Birim detayı (tasarım 7.7, sağ panel): ad, tür, kod, üst birim, (bayide) şehir/adres/iletişim, kişi sayısı,
// alt birimler, değişiklik geçmişi. Eylemler (yalnız "Birimleri yönet" yetkisiyle): Düzenle, Alt birim ekle, Taşı, Pasife al.
import { Link } from 'react-router';
import { ArrowLeft, FolderInput, Pencil, Plus, Power, Users } from 'lucide-react';
import type { UnitNode, UnitType } from '@anket/api';
import { formatDateTime, useTranslation } from '@anket/i18n';
import { Button, ErrorState, Skeleton } from '@anket/ui';
import { useUnit } from '../people/queries';
import { ICONS } from './UnitTreePanel';

interface Props {
  id: string;
  units: UnitNode[];
  types: UnitType[];
  canManage: boolean;
  /** Kişi listesi izni (people.manage) yoksa "Kişileri gör" bağlantısı çizilmez: tıklayınca erişim yok ekranına düşerdi. */
  canSeePeople: boolean;
  onEdit: () => void;
  onAddChild: () => void;
  onMove: () => void;
  onToggle: (active: boolean) => void;
  onSelect: (id: string) => void;
  onBack?: () => void; // telefonda "← Ağaç"
}

export function UnitDetailPanel({ id, units, types, canManage, canSeePeople, onEdit, onAddChild, onMove, onToggle, onSelect, onBack }: Props) {
  const { t } = useTranslation('panel');
  const f = (k: string, o?: Record<string, unknown>) => t(`units.${k}`, o ?? {});
  const { data: u, isLoading, isError } = useUnit(id);
  if (isLoading) return <section className="ui-card upanel"><Skeleton height={260} /></section>;
  if (isError || !u) return <section className="ui-card upanel"><ErrorState title={f('loadError')} /></section>;
  const type = types.find((x) => x.id === u.typeId);
  const Icon = ICONS[type?.icon ?? 'folder'];
  const parent = units.find((x) => x.id === u.parentId);
  const children = units.filter((x) => x.parentId === u.id).sort((a, b) => a.name.localeCompare(b.name, 'tr'));

  return (
    <section className="ui-card upanel udetail" aria-labelledby="udetail-title">
      {onBack && <button type="button" className="back-link link-btn" onClick={onBack}><ArrowLeft size={16} aria-hidden="true" />{f('backToTree')}</button>}
      <header className="udetail__head">
        <Icon size={22} aria-hidden="true" />
        <div>
          <h2 id="udetail-title">{u.name}</h2>
          <p className="muted small">{type?.name}{u.code ? ` · ${f('code')}: ${u.code}` : ''}{u.active ? '' : ` · ${f('inactiveTag')}`}</p>
        </div>
        {canManage && <Button variant="ghost" size="sm" icon={Pencil} onClick={onEdit}>{f('edit')}</Button>}
      </header>

      <dl className="wz-facts">
        <div><dt>{f('parent')}</dt><dd>{parent ? <button type="button" className="link-btn" onClick={() => onSelect(parent.id)}>{parent.name}</button> : '—'}</dd></div>
        <div><dt>{f('people')}</dt><dd className="table__num">{f('peopleValue', { total: u.total, direct: u.people })}</dd></div>
        {(u.city || type?.dealerLike) && <div><dt>{f('city')}</dt><dd>{u.city || '—'}</dd></div>}
        {u.address && <div><dt>{f('address')}</dt><dd>{u.address}</dd></div>}
        {u.contact && <div><dt>{f('contact')}</dt><dd>{u.contact}</dd></div>}
      </dl>
      {canSeePeople && u.total > 0 && (
        <Link className="link-btn udetail__people" to={`/kisiler?birim=${u.id}`}><Users size={14} aria-hidden="true" />{f('seePeople')}</Link>
      )}

      {canManage && (
        <div className="udetail__acts">
          {u.active && <Button variant="secondary" size="sm" icon={Plus} onClick={onAddChild}>{f('addChild')}</Button>}
          {u.parentId && <Button variant="secondary" size="sm" icon={FolderInput} onClick={onMove}>{f('move')}</Button>}
          {u.parentId && <Button variant={u.active ? 'danger' : 'secondary'} size="sm" icon={Power} onClick={() => onToggle(!u.active)}>{f(u.active ? 'deactivate' : 'activate')}</Button>}
        </div>
      )}

      <h3 className="wz-sub">{f('children')}</h3>
      {children.length ? (
        <ul className="udetail__kids">
          {children.map((c) => <li key={c.id}><button type="button" className="link-btn" onClick={() => onSelect(c.id)}>{c.name}</button> <span className="muted small table__num">({c.total})</span></li>)}
        </ul>
      ) : <p className="muted small">{f('noChildren')}</p>}

      <h3 className="wz-sub">{f('history')}</h3>
      {u.history.length ? (
        <ol className="phist">{u.history.map((h, i) => <li key={i}><span className="muted small">{formatDateTime(h.at)} · {h.by}</span><span>{h.text}</span></li>)}</ol>
      ) : <p className="muted small">{f('noHistory')}</p>}
    </section>
  );
}
