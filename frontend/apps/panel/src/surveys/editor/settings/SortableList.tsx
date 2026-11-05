// Sürüklenip sıralanan seçenek/satır listesi + "Toplu yapıştır" (her satır bir seçenek).
import { useState } from 'react';
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ClipboardPaste, GripVertical, Plus, X } from 'lucide-react';
import type { Option } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Field, Modal } from '@anket/ui';
import { uid } from '../typeMeta';

export function SortableList({ items, onChange, readOnly, itemLabel }: { items: Option[]; onChange: (next: Option[]) => void; readOnly: boolean; itemLabel: 'option' | 'row' }) {
  const { t } = useTranslation('panel');
  const [pasteOpen, setPasteOpen] = useState(false);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function onDragEnd(e: DragEndEvent) {
    if (!e.over || e.active.id === e.over.id) return;
    const from = items.findIndex((o) => o.id === e.active.id);
    const to = items.findIndex((o) => o.id === e.over!.id);
    onChange(arrayMove(items, from, to));
  }

  return (
    <>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={items.map((o) => o.id)} strategy={verticalListSortingStrategy}>
          <ul className="sort-list">
            {items.map((o, i) => (
              <SortableRow
                key={o.id}
                item={o}
                index={i}
                readOnly={readOnly}
                label={t(`editor.s.${itemLabel}N`, { n: i + 1 })}
                canRemove={items.length > 1}
                onLabel={(label) => onChange(items.map((x) => (x.id === o.id ? { ...x, label } : x)))}
                onRemove={() => onChange(items.filter((x) => x.id !== o.id))}
              />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
      {!readOnly && (
        <div className="sort-list__actions">
          <button type="button" className="link-btn" onClick={() => onChange([...items, { id: uid(itemLabel === 'row' ? 'r' : 'o'), label: '' }])}>
            <Plus size={14} />{t(itemLabel === 'row' ? 'editor.s.addRow' : 'editor.addOption')}
          </button>
          <button type="button" className="link-btn" onClick={() => setPasteOpen(true)}>
            <ClipboardPaste size={14} />{t('editor.s.bulkPaste')}
          </button>
        </div>
      )}
      <BulkPasteModal
        open={pasteOpen}
        onClose={() => setPasteOpen(false)}
        onApply={(lines, mode) => {
          const added = lines.map((label) => ({ id: uid(itemLabel === 'row' ? 'r' : 'o'), label }));
          onChange(mode === 'replace' ? added : [...items.filter((x) => x.label.trim()), ...added]);
          setPasteOpen(false);
        }}
      />
    </>
  );
}

function SortableRow({ item, index, readOnly, label, canRemove, onLabel, onRemove }: {
  item: Option; index: number; readOnly: boolean; label: string; canRemove: boolean; onLabel: (v: string) => void; onRemove: () => void;
}) {
  const { t } = useTranslation('panel');
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: item.id, disabled: readOnly });
  return (
    <li ref={setNodeRef} className={'sort-row' + (isDragging ? ' is-dragging' : '')} style={{ transform: CSS.Transform.toString(transform), transition }}>
      {!readOnly && (
        <button type="button" className="sort-row__handle" {...attributes} {...listeners} aria-label={t('editor.dnd.reorder', { n: index + 1 })}>
          <GripVertical size={14} />
        </button>
      )}
      <input className="ui-input" value={item.label} maxLength={200} aria-label={label} onChange={(e) => onLabel(e.target.value)} />
      {!readOnly && canRemove && (
        <button type="button" className="icon-btn icon-btn--sm" aria-label={t('editor.removeOption', { n: index + 1 })} onClick={onRemove}>
          <X size={14} />
        </button>
      )}
    </li>
  );
}

function BulkPasteModal({ open, onClose, onApply }: { open: boolean; onClose: () => void; onApply: (lines: string[], mode: 'append' | 'replace') => void }) {
  const { t } = useTranslation('panel');
  const [text, setText] = useState('');
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 100);
  return (
    <Modal
      open={open}
      title={t('editor.s.bulkPaste')}
      onClose={onClose}
      closeLabel={t('common:actions.close')}
      width={480}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t('common:actions.cancel')}</Button>
          <Button variant="secondary" disabled={!lines.length} onClick={() => { onApply(lines, 'replace'); setText(''); }}>{t('editor.s.pasteReplace')}</Button>
          <Button disabled={!lines.length} onClick={() => { onApply(lines, 'append'); setText(''); }}>{t('editor.s.pasteAppend', { count: lines.length })}</Button>
        </>
      }
    >
      <Field label={t('editor.s.pasteLabel')} htmlFor="bulk" hint={t('editor.s.pasteHint')}>
        <textarea id="bulk" className="ui-input" rows={8} value={text} onChange={(e) => setText(e.target.value)} autoFocus />
      </Field>
    </Modal>
  );
}
