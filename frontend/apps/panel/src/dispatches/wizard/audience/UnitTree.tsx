// Onay kutulu birim ağacı (Birimler ve Bayiler sekmeleri). "Alt birimler dahil" açıkken seçilen birimin
// alt birimleri işaretli ve kilitli görünür (ayrıca seçilmelerine gerek yok).
import type { ScopeUnit } from '@anket/api';
import { useTranslation } from '@anket/i18n';

interface Props {
  units: ScopeUnit[];
  selected: string[];
  cascade: boolean;
  onToggle: (id: string) => void;
  label: string;
}

export function UnitTree({ units, selected, cascade, onToggle, label }: Props) {
  const { t } = useTranslation('panel');
  const ids = new Set(units.map((u) => u.id));
  const children = (pid: string | null) => units.filter((u) => (ids.has(u.parentId ?? '') ? u.parentId : null) === pid);
  // Toplam kişi (alt birimler dahil) — yalnız bilgi
  const total = (id: string): number => units.find((u) => u.id === id)!.people + children(id).reduce((n, c) => n + total(c.id), 0);

  const render = (pid: string | null, inherited: boolean) => {
    const list = children(pid);
    if (!list.length) return null;
    return (
      <ul className={pid ? 'utree__sub' : 'utree'} role={pid ? 'group' : 'tree'} aria-label={pid ? undefined : label}>
        {list.map((u) => {
          const own = selected.includes(u.id);
          const implied = inherited && cascade;
          return (
            <li key={u.id} role="treeitem" aria-selected={own || implied}>
              <label className={'utree__row' + (implied ? ' is-implied' : '')}>
                <input type="checkbox" checked={own || implied} disabled={implied} onChange={() => onToggle(u.id)} />
                <span className="utree__name">{u.name}</span>
                <span className="utree__count">{t('wizard.aud.people', { count: total(u.id) })}</span>
              </label>
              {render(u.id, own || implied)}
            </li>
          );
        })}
      </ul>
    );
  };

  return render(null, false);
}
