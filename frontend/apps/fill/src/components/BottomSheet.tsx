// Alttan açılan pencere (telefonda alttan, geniş ekranda ortada).
// Esc ile kapanır, açılınca odak içeri taşınır, kapanınca açan öğeye döner (erişilebilirlik).
import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from '@anket/i18n';

interface Props {
  open: boolean;
  title: string;
  onClose?: () => void; // verilmezse kapatılamaz (ör. zorunlu adım)
  children: ReactNode;
}

export function BottomSheet({ open, title, onClose, children }: Props) {
  const { t } = useTranslation();
  const panelRef = useRef<HTMLDivElement>(null);
  // Kapatma fonksiyonu her çizimde değişebilir; ref'te tutarak odağın tekrar tekrar kaymasını önleriz
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeRef.current?.();
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      previous?.focus();
    };
  }, [open]);

  if (!open) return null;
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        ref={panelRef}
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()} // içeri tıklama kapatmasın
      >
        <div className="sheet__head">
          <h2 className="sheet__title">{title}</h2>
          {onClose && (
            <button type="button" className="fill-icon-btn" aria-label={t('actions.close')} onClick={onClose}>
              <X size={22} aria-hidden="true" />
            </button>
          )}
        </div>
        {children}
      </div>
    </div>
  );
}
