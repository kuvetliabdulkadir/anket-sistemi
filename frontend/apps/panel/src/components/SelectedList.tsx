// Seçilenler listesi: çoklu seçimde kimin seçildiği tek bakışta görünür, tek tıkla çıkarılır.
// Rapor erişimi çekmecesi ve gönderim sihirbazının kişi seçimi kullanır. Stil: panel.css (.selist).
import { X } from 'lucide-react';

interface Props {
  title: string;
  items: { id: string; name: string; sub?: string | null }[];
  emptyText: string;
  removeLabel: (name: string) => string;
  onRemove: (id: string) => void;
}

export function SelectedList({ title, items, emptyText, removeLabel, onRemove }: Props) {
  return (
    <section className="selist" aria-label={title}>
      <p className="selist__title">{title}</p>
      {items.length === 0 ? (
        <p className="muted small">{emptyText}</p>
      ) : (
        <ul className="selist__items">
          {items.map((x) => (
            <li key={x.id} className="selist__item">
              <span className="selist__name">
                {x.name}
                {x.sub && <span className="muted small"> · {x.sub}</span>}
              </span>
              <button type="button" className="selist__remove" aria-label={removeLabel(x.name)} onClick={() => onRemove(x.id)}>
                <X size={14} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
