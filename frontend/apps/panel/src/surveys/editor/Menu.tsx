// Küçük açılır menü ("⋯"): dışarı tıklayınca veya Esc ile kapanır, oklarla gezilir.
// Alt menüsü olan öğe (ör. "Tipi değiştir") aynı kutuda alt listeyi açar, "Geri" ile dönülür.
import { useEffect, useId, useLayoutEffect, useRef, useState, type ComponentType, type KeyboardEvent, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, MoreHorizontal } from 'lucide-react';
import './menu.css';

export interface MenuItem {
  label: string;
  icon?: ComponentType<{ size?: number }>;
  onSelect?: () => void;
  items?: MenuItem[]; // alt menü
  danger?: boolean;
  disabled?: boolean;
  hint?: string; // sağda küçük açıklama (ör. "Ctrl+D")
}

interface Props {
  label: string; // tetikleyici butonun ekran okuyucu metni
  items: MenuItem[];
  backLabel: string;
  trigger?: ReactNode; // varsayılan: ⋯ ikonu
  align?: 'left' | 'right';
}

export function Menu({ label, items, backLabel, trigger, align = 'right' }: Props) {
  const [open, setOpen] = useState(false);
  const [sub, setSub] = useState<MenuItem | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const pop = useRef<HTMLDivElement>(null);
  // Açılır kutunun ekrandaki konumu (position:fixed). Tetikleyici butonun yerinden hesaplanır;
  // aşağı sığmazsa yukarı açılır.
  const [pos, setPos] = useState<{ top?: number; bottom?: number; left?: number; right?: number } | null>(null);

  const close = (focusBack = true) => {
    setOpen(false);
    setSub(null);
    if (focusBack) btn.current?.focus();
  };

  // Dışarı tıklayınca kapat
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) close(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  // Açılır kutuyu butona göre yerleştir; aşağı sığmazsa yukarı aç. Kaydırma/boyut değişince güncelle.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const el = btn.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const h = pop.current?.offsetHeight ?? 0;
      const openUp = r.bottom + 4 + h > window.innerHeight && r.top - 4 - h > 0;
      setPos({
        ...(openUp ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }),
        ...(align === 'right' ? { right: window.innerWidth - r.right } : { left: r.left }),
      });
    };
    place();
    window.addEventListener('scroll', place, true); // iç kaydırmaları da yakala
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open, sub, align]);

  // Açılınca ilk öğeye odaklan
  useEffect(() => {
    if (open) box.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus();
  }, [open, sub]);

  function onKeyDown(e: KeyboardEvent) {
    const list = Array.from(box.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []);
    const i = list.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      list[(i + 1) % list.length]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      list[(i - 1 + list.length) % list.length]?.focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (sub) setSub(null);
      else close();
    }
  }

  const shown = sub?.items ?? items;

  return (
    <div className="menu" ref={box} onKeyDown={open ? onKeyDown : undefined}>
      <button
        ref={btn}
        type="button"
        className="icon-btn"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={(e) => {
          e.stopPropagation(); // kartı seçmesin
          setOpen((o) => !o);
          setSub(null);
        }}
      >
        {trigger ?? <MoreHorizontal size={18} />}
      </button>
      {open && (
        <div
          id={menuId}
          ref={pop}
          role="menu"
          className={`menu__pop menu__pop--${align}`}
          style={pos ? { top: pos.top, bottom: pos.bottom, left: pos.left, right: pos.right } : { visibility: 'hidden', top: 0, left: 0 }}
          onClick={(e) => e.stopPropagation()}
        >
          {sub && (
            <button type="button" role="menuitem" className="menu__item menu__item--back" onClick={() => setSub(null)}>
              <ChevronLeft size={16} />
              {backLabel}
            </button>
          )}
          {shown.map((it) => (
            <button
              key={it.label}
              type="button"
              role="menuitem"
              disabled={it.disabled}
              className={'menu__item' + (it.danger ? ' is-danger' : '')}
              onClick={() => {
                if (it.items) return setSub(it);
                close();
                it.onSelect?.();
              }}
            >
              {it.icon && <it.icon size={16} />}
              <span className="menu__label">{it.label}</span>
              {it.hint && <span className="menu__hint">{it.hint}</span>}
              {it.items && <ChevronRight size={16} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
