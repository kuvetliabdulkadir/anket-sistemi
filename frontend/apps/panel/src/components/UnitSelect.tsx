// Birim seçici: ağaç sırasıyla girintili açılır liste (kapsamdaki birimler). Kişi formu, süzgeçler, grup kuralı
// ve birim formu kullanır. "exclude" verilen birim ve altları seçilemez (birim kendi altına taşınamaz).
import type { SelectHTMLAttributes } from 'react';
import type { UnitNode } from '@anket/api';
import { useTranslation } from '@anket/i18n';

/** Ağacı derinlik-önce sıraya dizer: [birim, derinlik] */
export function treeOrder(units: UnitNode[]): [UnitNode, number][] {
  const out: [UnitNode, number][] = [];
  const ids = new Set(units.map((u) => u.id));
  const walk = (parent: string | null, depth: number) =>
    units
      .filter((u) => (parent === null ? !u.parentId || !ids.has(u.parentId) : u.parentId === parent))
      .sort((a, b) => a.name.localeCompare(b.name, 'tr'))
      .forEach((u) => {
        out.push([u, depth]);
        walk(u.id, depth + 1);
      });
  walk(null, 0);
  return out;
}

export function descendants(units: UnitNode[], id: string): Set<string> {
  const out = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    units.forEach((u) => {
      if (u.parentId && out.has(u.parentId) && !out.has(u.id)) {
        out.add(u.id);
        grew = true;
      }
    });
  }
  return out;
}

interface Props extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'onChange'> {
  units: UnitNode[];
  value: string;
  onChange: (id: string) => void;
  empty?: string; // boş seçenek metni ("Tüm birimler", "Birim seçin")
  exclude?: string;
  only?: (u: UnitNode) => boolean; // ör. yalnız bayi gibi davranan türler
}

export function UnitSelect({ units, value, onChange, empty, exclude, only, className = '', ...rest }: Props) {
  const { t } = useTranslation('panel');
  const off = exclude ? descendants(units, exclude) : new Set<string>();
  // Seçili birim listede yoksa (kapsam dışında kalmış kayıtlı bir değer) kutu sessizce
  // boş görünürdü; kullanıcı kuralın silindiğini sanır. Değer korunuyor, nedeni yazılıyor.
  const disi = value !== '' && !units.some((u) => u.id === value);
  return (
    <select {...rest} className={`ui-input ${className}`} value={value} onChange={(e) => onChange(e.target.value)}>
      {empty !== undefined && <option value="">{empty}</option>}
      {disi && <option value={value} disabled>{t('units.outOfScopeOption')}</option>}
      {treeOrder(units).map(([u, d]) => (
        <option key={u.id} value={u.id} disabled={off.has(u.id) || (only ? !only(u) : false)}>
          {'\u00a0\u00a0\u00a0'.repeat(d)}{u.name}{u.active ? '' : ` (${t('units.inactiveTag')})`}
        </option>
      ))}
    </select>
  );
}
