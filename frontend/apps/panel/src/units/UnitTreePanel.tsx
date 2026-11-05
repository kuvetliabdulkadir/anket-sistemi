// Birim ağacı (tasarım 7.7, sol panel): aç/kapa, arama (eşleşen dallar açılır, eşleşme vurgulu), tür ikonu, kişi sayısı,
// pasif birimler soluk. Yönetme yetkisi varsa sürükle-bırak ile taşıma (bırakınca onay penceresi açılır).
import { useState, type DragEvent, type ReactNode } from 'react';
import { Briefcase, Building2, ChevronDown, ChevronRight, Factory, Folder, Map, Search, Store } from 'lucide-react';
import type { UnitIcon, UnitNode, UnitType } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Switch } from '@anket/ui';

export const ICONS: Record<UnitIcon, typeof Folder> = { building: Building2, factory: Factory, store: Store, map: Map, folder: Folder, briefcase: Briefcase };

const fold = (s: string) => s.toLocaleLowerCase('tr');

interface Props {
  units: UnitNode[];
  types: UnitType[];
  selected: string | null;
  onSelect: (id: string) => void;
  showInactive: boolean;
  onShowInactive: (v: boolean) => void;
  canMove: boolean;
  onMove: (id: string, parentId: string) => void;
}

export function UnitTreePanel({ units, types, selected, onSelect, showInactive, onShowInactive, canMove, onMove }: Props) {
  const { t } = useTranslation('panel');
  const [q, setQ] = useState('');
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [over, setOver] = useState<string | null>(null);
  const ids = new Set(units.map((u) => u.id));
  const kids = (id: string | null) =>
    units.filter((u) => (id === null ? !u.parentId || !ids.has(u.parentId) : u.parentId === id)).sort((a, b) => a.name.localeCompare(b.name, 'tr'));

  // Arama: eşleşen birimler ve tüm ataları görünür
  const term = fold(q.trim());
  const visible = new Set<string>();
  if (term) {
    units.filter((u) => fold(u.name).includes(term) || fold(u.code).includes(term)).forEach((u) => {
      let cur: UnitNode | undefined = u;
      while (cur) {
        visible.add(cur.id);
        cur = units.find((x) => x.id === cur!.parentId);
      }
    });
  }

  const drop = (e: DragEvent, target: string) => {
    e.preventDefault();
    setOver(null);
    const id = e.dataTransfer.getData('text/unit');
    if (id && id !== target) onMove(id, target);
  };

  const render = (u: UnitNode, depth: number): ReactNode => {
    if (term && !visible.has(u.id)) return null;
    const children = kids(u.id);
    const open = term ? true : !closed.has(u.id);
    const type = types.find((x) => x.id === u.typeId);
    const Icon = ICONS[type?.icon ?? 'folder'];
    const hit = term && fold(u.name).includes(term);
    return (
      <li key={u.id} role="treeitem" aria-expanded={children.length ? open : undefined} aria-selected={selected === u.id}>
        <div className={'utree__row' + (selected === u.id ? ' is-selected' : '') + (u.active ? '' : ' is-inactive') + (over === u.id ? ' is-over' : '')}
          style={{ paddingLeft: 8 + depth * 18 }}
          draggable={canMove && !!u.parentId} onDragStart={(e) => e.dataTransfer.setData('text/unit', u.id)}
          onDragOver={(e) => { if (canMove) { e.preventDefault(); setOver(u.id); } }} onDragLeave={() => setOver(null)} onDrop={(e) => drop(e, u.id)}>
          {children.length ? (
            <button type="button" className="icon-btn icon-btn--sm" aria-label={t(open ? 'units.collapse' : 'units.expand', { name: u.name })}
              onClick={() => setClosed((s) => { const n = new Set(s); if (n.has(u.id)) n.delete(u.id); else n.add(u.id); return n; })}>
              {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </button>
          ) : <span className="utree__pad" />}
          <button type="button" className="utree__name" onClick={() => onSelect(u.id)}>
            <Icon size={15} aria-hidden="true" />
            <span className={hit ? 'utree__hit' : undefined}>{u.name}</span>
            {!u.active && <span className="muted small">({t('units.inactiveTag')})</span>}
          </button>
          <span className="utree__count table__num" title={t('units.peopleHint')}>{u.total}</span>
        </div>
        {children.length > 0 && open && <ul role="group">{children.map((c) => render(c, depth + 1))}</ul>}
      </li>
    );
  };

  return (
    <aside className="ui-card upanel utree">
      <label className="fbar__search">
        <Search size={16} aria-hidden="true" />
        <span className="sr-only">{t('units.search')}</span>
        <input className="ui-input" type="search" value={q} placeholder={t('units.search')} onChange={(e) => setQ(e.target.value)} />
      </label>
      <Switch checked={showInactive} onChange={onShowInactive} label={t('units.showInactive')} />
      {term && visible.size === 0 && <p className="muted small">{t('units.noMatch')}</p>}
      <ul role="tree" aria-label={t('units.treeLabel')} className="utree__list">{kids(null).map((u) => render(u, 0))}</ul>
      {canMove && <p className="muted small">{t('units.dragHint')}</p>}
    </aside>
  );
}
