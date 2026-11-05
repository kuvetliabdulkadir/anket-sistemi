// Sağdan açılan çekmece (tasarım 2.5): önizleme ve ayrıntı panelleri için.
// Modal gibi tarayıcının <dialog> öğesini kullanır: odak içeride kalır, Esc ile kapanır.
// Pencereden farklı olarak arka plana tıklayınca da kapanır (içinde yarım kalacak form yoktur).
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

interface DrawerProps {
  open: boolean;
  title: string;
  onClose: () => void;
  closeLabel: string;
  children: ReactNode;
  footer?: ReactNode;
  width?: number; // masaüstü genişliği; telefonda tam ekran
}

export function Drawer({ open, title, onClose, closeLabel, children, footer, width = 480 }: DrawerProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="ui-drawer"
      style={{ width }}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      // Arka plana tıklama: tıklanan öğe dialog'un kendisiyse içerik dışıdır
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      {open && (
        <div className="ui-drawer__inner">
          <header className="ui-modal__head">
            <h2 id={titleId} className="ui-modal__title">{title}</h2>
            <button type="button" className="ui-modal__close" onClick={onClose} aria-label={closeLabel}>
              <X size={18} />
            </button>
          </header>
          <div className="ui-drawer__body">{children}</div>
          {footer && <footer className="ui-modal__foot">{footer}</footer>}
        </div>
      )}
    </dialog>
  );
}
