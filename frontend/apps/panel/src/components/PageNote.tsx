// Sayfa düzeyindeki durum kutusu (ör. "Onay bekliyor", "Bu yönetici pasif"): ikon + kalın başlık + açıklama + isteğe bağlı eylem.
// Satır içi küçük notlar için formBits'teki Note kullanılır; bu kutu başlığın altında, içerikle aynı genişlikte durur.
import type { ReactNode } from 'react';
import { CircleAlert, Info, TriangleAlert } from 'lucide-react';

interface Props {
  tone?: 'info' | 'warn' | 'error';
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}

export function PageNote({ tone = 'info', title, children, action }: Props) {
  const Icon = tone === 'error' ? CircleAlert : tone === 'warn' ? TriangleAlert : Info;
  return (
    <div className={`pnote pnote--${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      <span className="pnote__icon" aria-hidden="true"><Icon size={18} /></span>
      <div className="pnote__body">
        <strong className="pnote__title">{title}</strong>
        {children && <p className="pnote__text">{children}</p>}
      </div>
      {action && <div className="pnote__action">{action}</div>}
    </div>
  );
}
