// Birim seçici: ağaç sırasıyla girintili açılır liste (kapsamdaki birimler). Kişi formu, süzgeçler, grup kuralı
// ve birim formu kullanır. "exclude" verilen birim ve altları seçilemez (birim kendi altına taşınamaz).
import type { SelectHTMLAttributes } from 'react';
import type { UnitNode } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { SearchSelect, type SearchOption } from './SearchSelect';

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

/**
 * Aranabilir birim seçici. Birim ağacı yüzlerce satır olabildiği için tarayıcının <select>
 * kutusu (ekranı kaplıyordu) yerine SearchSelect: liste en fazla 240px, yazarak süzülür.
 * Ağaç girintisi listede korunur.
 */
export function UnitSelect({ units, value, onChange, empty, exclude, only, className = '', id, disabled, ...rest }: Props) {
  const { t } = useTranslation('panel');
  const off = exclude ? descendants(units, exclude) : new Set<string>();
  // Seçili birim listede yoksa (kapsam dışında kalmış kayıtlı bir değer) kutu sessizce
  // boş görünürdü; kullanıcı kuralın silindiğini sanır. Değer korunuyor, nedeni yazılıyor.
  const disi = value !== '' && !units.some((u) => u.id === value);
  const options: SearchOption[] = [
    ...(disi ? [{ value, label: t('units.outOfScopeOption'), disabled: true }] : []),
    ...treeOrder(units).map(([u, d]): SearchOption => ({
      value: u.id,
      label: `${u.name}${u.active ? '' : ` (${t('units.inactiveTag')})`}`,
      indent: d,
      disabled: off.has(u.id) || (only ? !only(u) : false),
    })),
  ];
  return (
    <SearchSelect
      id={id}
      className={className}
      aria-label={rest['aria-label']}
      value={value}
      options={options}
      emptyLabel={empty}
      noMatch={t('units.noMatch')}
      disabled={disabled}
      onChange={onChange}
    />
  );
}
