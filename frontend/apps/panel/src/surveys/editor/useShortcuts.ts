// Editör klavye kısayolları (tasarım 5.1):
// Ctrl+S kaydet · Ctrl+D kopyala · Delete sil (geri alınabilir) · Alt+↑/↓ taşı · Ctrl+P önizle.
import { useEffect, useRef } from 'react';

interface Handlers {
  save: () => void;
  preview?: () => void;
  duplicate: (id: string) => void;
  remove: (id: string) => void;
  moveBy: (id: string, delta: -1 | 1) => void;
}

export function useShortcuts(selectedId: string | null, enabled: boolean, handlers: Handlers) {
  // Son işlevler ref'te: her çizimde dinleyiciyi yeniden kurmaya gerek yok
  const h = useRef(handlers);
  h.current = handlers;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      const typing = (e.target as HTMLElement)?.closest?.('input, textarea, select, [contenteditable="true"]');

      if (mod && key === 's') {
        e.preventDefault();
        h.current.save();
        return;
      }
      if (mod && key === 'p' && h.current.preview) {
        e.preventDefault();
        h.current.preview();
        return;
      }
      if (!enabled || !selectedId) return;
      if (mod && key === 'd') {
        e.preventDefault();
        h.current.duplicate(selectedId);
      } else if (e.key === 'Delete' && !typing) {
        e.preventDefault();
        h.current.remove(selectedId);
      } else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        h.current.moveBy(selectedId, e.key === 'ArrowUp' ? -1 : 1);
        requestAnimationFrame(() => document.getElementById(`qcard-${selectedId}`)?.scrollIntoView({ block: 'nearest' }));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedId, enabled]);
}
