// Panel genelinde tek açılır kutu. Tarayıcının kendi <select> kutusu işletim sistemine göre farklı
// görünüyor ve uzun listede ekranı kaplıyordu; bu bileşen aynı <option> yapısını kabul edip
// (eski kodu elle değiştirmeden) özel bir liste çizer: en fazla 240px, kendi içinde kayar.
//
// Kullanım <select> ile aynı:
//   <Select value={x} onChange={(e) => set(e.target.value)}> <option value="a">A</option> ... </Select>
// Varsayılan: yazma YOK, yalnız açılır liste (28 Kasım; mobilde klavye açılıyordu). Yüzlerce kayıt
// olabilecek listelerde (anket seçici) `searchable` verilir, o zaman yazarak aranır.
// onChange, <select>'inki gibi `e.target.value` verir (değer her zaman metin).
import { Children, Fragment, isValidElement, useMemo, type ReactNode } from 'react';
import { useTranslation } from '@anket/i18n';
import { SearchSelect, type SearchOption } from './SearchSelect';

/** <option> içeriğini düz metne çevirir ({'  '.repeat(d)}{ad} gibi parçalı çocuklar dahil). */
function metin(n: ReactNode): string {
  if (n === null || n === undefined || typeof n === 'boolean') return '';
  if (typeof n === 'string' || typeof n === 'number') return String(n);
  if (Array.isArray(n)) return n.map(metin).join('');
  if (isValidElement<{ children?: ReactNode }>(n)) return metin(n.props.children);
  return '';
}

function topla(cocuklar: ReactNode, out: SearchOption[]): void {
  Children.forEach(cocuklar, (c) => {
    if (!isValidElement<{ value?: string | number; disabled?: boolean; children?: ReactNode }>(c)) return;
    if (c.type === Fragment) return topla(c.props.children, out);
    if (c.type === 'optgroup') return topla(c.props.children, out);
    if (c.type !== 'option') return;
    const label = metin(c.props.children);
    out.push({ value: String(c.props.value ?? label), label, disabled: c.props.disabled });
  });
}

interface Props {
  id?: string;
  className?: string;
  value?: string | number | null;
  onChange?: (e: { target: { value: string } }) => void;
  disabled?: boolean;
  title?: string;
  children?: ReactNode;
  'aria-label'?: string;
  /** Yazarak arama (yalnız çok uzun olabilen listeler) */
  searchable?: boolean;
}

export function Select({ id, className = '', value, onChange, disabled, title, children, searchable = false, 'aria-label': ariaLabel }: Props) {
  const { t } = useTranslation('panel');
  const options = useMemo(() => {
    const out: SearchOption[] = [];
    topla(children, out);
    return out;
  }, [children]);

  // Eski <select>'e verilen "ui-input" kabın değil iç kutunun stilidir; kapta tekrarlanmasın.
  const kap = className.split(/\s+/).filter((c) => c && c !== 'ui-input').join(' ');

  return (
    <SearchSelect
      id={id}
      className={kap}
      aria-label={ariaLabel}
      title={title}
      value={value === null || value === undefined ? '' : String(value)}
      options={options}
      searchable={searchable}
      noMatch={t('select.noMatch')}
      disabled={disabled}
      onChange={(v) => onChange?.({ target: { value: v } })}
    />
  );
}
