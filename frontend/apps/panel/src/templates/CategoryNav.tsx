// Soldaki kategori listesi (sayılarıyla). Telefonda yer kaplamasın diye açılır liste olur.
// Yalnız o sekmede şablonu olan kategoriler listelenir.
import { Select } from '../components/Select';
import type { Category } from '@anket/api';
import { useTranslation } from '@anket/i18n';

interface Props {
  cats: Category[];
  counts: Map<string, number>; // kategori kimliği → şablon sayısı
  total: number;
  value: string | null;
  onChange: (id: string | null) => void;
  compact: boolean;
}

export function CategoryNav({ cats, counts, total, value, onChange, compact }: Props) {
  const { t } = useTranslation('panel');
  const shown = cats.filter((c) => counts.has(c.id));

  if (compact) {
    return (
      <Select
        className="ui-input tnav__select"
        aria-label={t('templates.categories')}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value || null)}
      >
        <option value="">{t('templates.allCategories')} ({total})</option>
        {shown.map((c) => <option key={c.id} value={c.id}>{c.name} ({counts.get(c.id)})</option>)}
      </Select>
    );
  }

  const item = (id: string | null, label: string, count: number, color?: string) => (
    <li key={id ?? 'all'}>
      <button
        type="button"
        className={'tnav__item' + (value === id ? ' is-active' : '')}
        aria-current={value === id ? 'true' : undefined}
        onClick={() => onChange(id)}
      >
        {color ? <span className="cat-dot" style={{ background: color }} aria-hidden="true" /> : <span className="tnav__dot-space" />}
        <span className="tnav__label">{label}</span>
        <span className="tnav__count">{count}</span>
      </button>
    </li>
  );

  return (
    <nav className="tnav" aria-label={t('templates.categories')}>
      <ul>
        {item(null, t('templates.allCategories'), total)}
        {shown.map((c) => item(c.id, c.name, counts.get(c.id) ?? 0, c.color))}
      </ul>
    </nav>
  );
}
