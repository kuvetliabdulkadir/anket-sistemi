// Dikey sütunlar (HTML): sayı histogramı, tarih dağılımı, NPS 0–10 dağılımı. Değer sütunun üstünde yazılır.
export interface Column {
  id: string;
  label: string;
  value: number;
  color?: string;
}

export function Columns({ items, label }: { items: Column[]; label: string }) {
  const max = Math.max(...items.map((x) => x.value), 1);
  return (
    <div className="cols" role="img" aria-label={`${label}: ${items.map((x) => `${x.label} ${x.value}`).join(', ')}`}>
      {items.map((x) => (
        <div key={x.id} className="cols__col">
          <span className="cols__val table__num">{x.value}</span>
          <span className="cols__track">
            <span className="cols__bar" style={{ height: `${(x.value / max) * 100}%`, background: x.color }} />
          </span>
          <span className="cols__label">{x.label}</span>
        </div>
      ))}
    </div>
  );
}
