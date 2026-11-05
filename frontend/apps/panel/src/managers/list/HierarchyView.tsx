// Hiyerarşi görünümü (tasarım 7.8.1): üst-alt yönetici ağacı. Üstü listede olmayan (süzgeçle gizlenen) kişi kök olur.
// Bilgi: üst yönetici alt yöneticinin anketlerini görmez; ağaç yalnız yetki/kapsam sınırını gösterir.
import { Link } from 'react-router';
import { CornerDownRight } from 'lucide-react';
import type { ManagerListItem } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { PackageCell, StatusBadge, useScopeText } from './ManagerTable';

export function HierarchyView({ items }: { items: ManagerListItem[] }) {
  const { t } = useTranslation('admin');
  const scope = useScopeText();
  const ids = new Set(items.map((m) => m.id));
  const kids = (id: string | null) =>
    items.filter((m) => (id === null ? !m.parentId || !ids.has(m.parentId) : m.parentId === id)).sort((a, b) => a.name.localeCompare(b.name, 'tr'));

  const branch = (id: string | null, depth: number) => {
    const list = kids(id);
    if (!list.length) return null;
    return (
      <ul className={depth ? 'mtree__kids' : 'mtree'} role={depth ? 'group' : 'tree'} aria-label={depth ? undefined : t('mgr.view.tree')}>
        {list.map((m) => (
          <li key={m.id} role="treeitem" aria-expanded={kids(m.id).length ? true : undefined}>
            <div className={'mtree__row' + (m.status === 'inactive' ? ' is-dim' : '')}>
              {depth > 0 && <CornerDownRight size={14} aria-hidden="true" className="mtree__arrow" />}
              <Link className="table__link" to={`/yoneticiler/${m.id}`}>{m.name}</Link>
              <span className="mtree__pkg"><PackageCell m={m} /></span>
              <span className="muted small">{scope(m)}</span>
              {m.status !== 'active' && <StatusBadge status={m.status} />}
            </div>
            {branch(m.id, depth + 1)}
          </li>
        ))}
      </ul>
    );
  };

  return <div className="ui-card mtree__wrap">{branch(null, 0)}</div>;
}
