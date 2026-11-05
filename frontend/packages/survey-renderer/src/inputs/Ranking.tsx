// Sıralama: sürükle-bırak + her satırda yukarı/aşağı okları (parmakla sürüklemek zor olabilir).
// Kişi sırayı hiç değiştirmediyse "onaylıyorum" kutusu ile mevcut sırayı cevap yapar.
import { useRef, useState, type PointerEvent } from 'react';
import { ChevronDown, ChevronUp, GripVertical } from 'lucide-react';
import { useTranslation } from '@anket/i18n';
import type { QuestionInputProps } from '../types';

export function Ranking({ question, value, onChange }: QuestionInputProps) {
  const { t } = useTranslation('fill');
  const options = question.options ?? [];
  const order: string[] = Array.isArray(value) ? value : options.map((o) => o.id);
  const byId = new Map(options.map((o) => [o.id, o.label]));
  const touched = Array.isArray(value);

  const move = (from: number, to: number) => {
    if (to < 0 || to >= order.length || from === to) return;
    const next = [...order];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    onChange(next);
  };

  /* --- Basit işaretçi (fare/parmak) ile sürükleme --- */
  const listRef = useRef<HTMLOListElement>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  const onPointerDown = (i: number) => (e: PointerEvent) => {
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    setDragIndex(i);
  };
  const onPointerMove = (e: PointerEvent) => {
    if (dragIndex == null || !listRef.current) return;
    // İşaretçinin altındaki satırı bul, sürüklenen öğeyi oraya taşı
    const items = Array.from(listRef.current.children) as HTMLElement[];
    const target = items.findIndex((el) => {
      const r = el.getBoundingClientRect();
      return e.clientY >= r.top && e.clientY <= r.bottom;
    });
    if (target !== -1 && target !== dragIndex) {
      move(dragIndex, target);
      setDragIndex(target);
    }
  };
  const onPointerUp = () => setDragIndex(null);

  return (
    <div>
      <p className="sr-hint">{t('question.rankingHint')}</p>
      <ol ref={listRef} className="sr-rank" onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
        {order.map((id, i) => (
          <li key={id} className={'sr-rank__item' + (dragIndex === i ? ' is-dragging' : '')}>
            <span className="sr-rank__handle" onPointerDown={onPointerDown(i)} aria-hidden="true">
              <GripVertical size={20} />
            </span>
            <span className="sr-rank__no">{i + 1}</span>
            <span className="sr-rank__label">{byId.get(id)}</span>
            <button type="button" className="sr-icon-btn" aria-label={t('question.moveUp')} disabled={i === 0} onClick={() => move(i, i - 1)}>
              <ChevronUp size={20} aria-hidden="true" />
            </button>
            <button type="button" className="sr-icon-btn" aria-label={t('question.moveDown')} disabled={i === order.length - 1} onClick={() => move(i, i + 1)}>
              <ChevronDown size={20} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ol>
      {/* Sıra hiç değişmediyse onay kutusu: varsayılan sıra kendiliğinden cevap sayılmaz */}
      {!touched && (
        <label className="sr-confirm">
          <input type="checkbox" onChange={(e) => e.target.checked && onChange(order)} />
          {t('question.rankingConfirm')}
        </label>
      )}
    </div>
  );
}
