// Yatay bar listesi (HTML): her satır etiket + ince bar + değer. Boyut puanları, seçimli sorular, sıralama
// ve kırılımlarda ortak. Değer metni her zaman yazılır (renge ya da bar boyuna bağlı kalınmaz).
import type { ReactNode } from 'react';

export interface HBar {
  id: string;
  label: ReactNode;
  value: number | null; // null = değer yok (ör. yetersiz yanıt): bar çizilmez
  text: ReactNode; // sağdaki değer metni
  sub?: ReactNode; // etiketin altında küçük not
  muted?: boolean;
}

export function HBars({ rows, max, label }: { rows: HBar[]; max: number; label?: string }) {
  return (
    <ul className="hbars" aria-label={label}>
      {rows.map((r) => (
        <li key={r.id} className={'hbars__row' + (r.muted ? ' is-muted' : '')}>
          <span className="hbars__label">
            {r.label}
            {r.sub && <span className="hbars__sub">{r.sub}</span>}
          </span>
          <span className="hbars__track" aria-hidden="true">
            {r.value !== null && <span className="hbars__bar" style={{ width: `${Math.max(0, Math.min(100, (r.value / max) * 100))}%` }} />}
          </span>
          <span className="hbars__value table__num">{r.text}</span>
        </li>
      ))}
    </ul>
  );
}
