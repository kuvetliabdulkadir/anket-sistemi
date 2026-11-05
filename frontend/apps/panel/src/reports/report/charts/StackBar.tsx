// %100 yığılmış yatay bar (ölçek, yıldız, anlamsal fark, matris satırları). Renk sırası sabittir: olumsuz → olumlu
// (--error, --warning, --text-3, #8CCBA8, --success). Parça %8'den genişse yüzdesi içine yazılır; lejant her zaman altta.
import type { ReactNode } from 'react';

const FIVE = ['var(--error)', 'var(--warning)', 'var(--text-3)', '#8CCBA8', 'var(--success)'];
const SEVEN = ['var(--error)', '#dd7c53', 'var(--warning)', 'var(--text-3)', '#a6d6bb', '#8CCBA8', 'var(--success)'];
export const stackColors = (n: number) => (n === 7 ? SEVEN : n === 5 ? FIVE : FIVE.slice(0, n));

export interface StackRow {
  id: string;
  label?: ReactNode;
  counts: number[];
  aside?: ReactNode; // sağda ortalama
}

export function StackBar({ rows, labels }: { rows: StackRow[]; labels: string[] }) {
  const colors = stackColors(labels.length);
  return (
    <div className="stack">
      <ul className="stack__rows">
        {rows.map((r) => {
          const total = r.counts.reduce((a, b) => a + b, 0) || 1;
          return (
            <li key={r.id} className={'stack__row' + (r.label ? '' : ' is-single')}>
              {r.label && <span className="stack__label">{r.label}</span>}
              <span className="stack__bar" role="img"
                aria-label={r.counts.map((n, i) => `${labels[i]}: %${Math.round((n / total) * 100)}`).join(', ')}>
                {r.counts.map((n, i) => {
                  const p = (n / total) * 100;
                  return n > 0 ? (
                    <span key={i} className="stack__seg" style={{ width: `${p}%`, background: colors[i] }}>
                      {p >= 8 && `%${Math.round(p)}`}
                    </span>
                  ) : null;
                })}
              </span>
              {r.aside && <span className="stack__aside table__num">{r.aside}</span>}
            </li>
          );
        })}
      </ul>
      <ul className="stack__legend" aria-hidden="true">
        {labels.map((l, i) => (
          <li key={i}><span className="stack__dot" style={{ background: colors[i] }} />{l}</li>
        ))}
      </ul>
    </div>
  );
}
