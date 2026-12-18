// Fotoğraf sorusunda eklenen fotoğrafı tam ekran gösterir.
// Dokununca gerçek boyut / ekrana sığdır; önceki-sonraki düğmeleri ve ← → tuşlarıyla gezilir, Esc kapatır.
import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useTranslation } from '@anket/i18n';

interface Props {
  srcs: string[];
  index: number;
  onIndex: (index: number) => void;
  onClose: () => void;
}

export function PhotoViewer({ srcs, index, onIndex, onClose }: Props) {
  const { t } = useTranslation('fill');
  const ref = useRef<HTMLDialogElement>(null);
  const [zoomed, setZoomed] = useState(false);
  const total = srcs.length;

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => { if (d?.open) d.close(); };
  }, []);
  useEffect(() => setZoomed(false), [index]);

  // Uçlarda başa/sona sarar
  const go = (step: number) => onIndex((index + step + total) % total);

  return (
    <dialog
      ref={ref}
      className="sr-viewer"
      aria-label={t('photo.viewer', { index: index + 1, total })}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onKeyDown={(e) => {
        if (total < 2) return;
        if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
        if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
      }}
    >
      <div className="sr-viewer__bar">
        <span>{t('photo.viewer', { index: index + 1, total })}</span>
        <button type="button" className="sr-viewer__btn" aria-label={t('photo.close')} title={t('photo.close')} onClick={onClose}>
          <X size={20} aria-hidden="true" />
        </button>
      </div>
      <div className={'sr-viewer__stage' + (zoomed ? ' is-zoomed' : '')}>
        <button type="button" className="sr-viewer__zoom" aria-pressed={zoomed} aria-label={t('photo.zoom')} title={t('photo.zoom')}
          onClick={() => setZoomed((v) => !v)}>
          <img referrerPolicy="no-referrer" src={srcs[index]} alt="" />
        </button>
      </div>
      {total > 1 && (
        <>
          <button type="button" className="sr-viewer__btn sr-viewer__nav sr-viewer__nav--prev" aria-label={t('photo.prev')} title={t('photo.prev')} onClick={() => go(-1)}>
            <ChevronLeft size={24} aria-hidden="true" />
          </button>
          <button type="button" className="sr-viewer__btn sr-viewer__nav sr-viewer__nav--next" aria-label={t('photo.next')} title={t('photo.next')} onClick={() => go(1)}>
            <ChevronRight size={24} aria-hidden="true" />
          </button>
        </>
      )}
    </dialog>
  );
}
