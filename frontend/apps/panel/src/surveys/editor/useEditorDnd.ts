// Editörün sürükle-bırak mantığı: palet → tuval (yeni soru), soru bankası → tuval, kart → başka yer (taşı).
// Bırakılacak yer bir kartın üstü/altı ya da bölüm sonudur; gösterge 2px altın çizgidir.
import { useState } from 'react';
import {
  KeyboardSensor, PointerSensor, closestCenter, pointerWithin, useSensor, useSensors,
  type Announcements, type CollisionDetection, type DragEndEvent, type DragMoveEvent, type DragStartEvent,
} from '@dnd-kit/core';
import { useTranslation } from '@anket/i18n';
import type { DropIndicator } from './Canvas';
import { allQuestions, findQuestion, moveQuestion, type Target } from './ops';
import type { DragData } from './Palette';
import { cloneQuestion, newQuestion } from './typeMeta';
import type { EditorState } from './useEditorState';

/** İmlecin altındaki alan; yoksa (klavyeyle taşırken) en yakın alan */
const collision: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  return hits.length ? hits : closestCenter(args);
};

/** Bırakma göstergesini hesaplar: kartın alt yarısındaysa "altına" */
function computeIndicator(e: DragMoveEvent | DragEndEvent): DropIndicator | null {
  const { over, active } = e;
  if (!over) return null;
  const overId = String(over.id);
  if (overId === String(active.id)) return null; // kartın kendi üstü
  if (overId.startsWith('end:')) return { overId, after: true };
  const r = active.rect.current.translated;
  const after = r ? r.top + r.height / 2 > over.rect.top + over.rect.height / 2 : false;
  return { overId, after };
}

export function useEditorDnd(state: EditorState) {
  const { t } = useTranslation('panel');
  const { sections, edit, addQuestionAt, setSelectedId } = state;
  const [active, setActive] = useState<DragData | null>(null);
  const [indicator, setIndicator] = useState<DropIndicator | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }), // küçük hareket tıklama sayılır
    useSensor(KeyboardSensor),
  );

  /** Göstergeden hedef yeri bulur */
  function targetOf(ind: DropIndicator): Target | 'new' | null {
    if (ind.overId === 'end:__new') return 'new';
    if (ind.overId.startsWith('end:')) {
      const sid = ind.overId.slice(4);
      return { sectionId: sid, index: sections.find((s) => s.id === sid)?.questions.length ?? 0 };
    }
    const f = findQuestion(sections, ind.overId.slice(2));
    return f ? { sectionId: f.section.id, index: f.i + (ind.after ? 1 : 0) } : null;
  }

  function onDragEnd(e: DragEndEvent) {
    const ind = computeIndicator(e);
    const data = e.active.data.current as DragData | undefined;
    setActive(null);
    setIndicator(null);
    const target = ind && targetOf(ind);
    if (!target || !data) return;

    if (data.kind === 'type') addQuestionAt(newQuestion(data.type, t), target);
    else if (data.kind === 'lib') addQuestionAt(cloneQuestion(data.question), target);
    else if (target !== 'new') {
      edit((s) => moveQuestion(s, data.id, target));
      setSelectedId(data.id);
    }
  }

  /* --- Ekran okuyucu duyuruları (Türkçe) --- */
  const nameOf = (id: string | number) => {
    const s = String(id);
    if (s.startsWith('type:')) return t(`qtype.${s.slice(5)}`);
    if (s.startsWith('lib:')) return t('editor.dnd.bankItem');
    const f = findQuestion(sections, s.slice(2));
    return f ? t('editor.questionN', { n: allQuestions(sections).indexOf(f.question) + 1 }) : t('editor.dnd.endOfSection');
  };
  const announcements: Announcements = {
    onDragStart: ({ active: a }) => t('editor.dnd.picked', { name: nameOf(a.id) }),
    onDragOver: ({ active: a, over }) => (over ? t('editor.dnd.over', { name: nameOf(a.id), target: nameOf(over.id) }) : undefined),
    onDragEnd: ({ active: a, over }) => (over ? t('editor.dnd.dropped', { name: nameOf(a.id), target: nameOf(over.id) }) : t('editor.dnd.cancelled')),
    onDragCancel: () => t('editor.dnd.cancelled'),
  };

  /** DndContext'e verilecek ayarlar */
  const contextProps = {
    sensors,
    collisionDetection: collision,
    onDragStart: (e: DragStartEvent) => setActive(e.active.data.current as DragData),
    onDragMove: (e: DragMoveEvent) => {
      const next = computeIndicator(e);
      setIndicator((cur) => (cur?.overId === next?.overId && cur?.after === next?.after ? cur : next));
    },
    onDragEnd,
    onDragCancel: () => {
      setActive(null);
      setIndicator(null);
    },
    accessibility: { announcements, screenReaderInstructions: { draggable: t('editor.dnd.instructions') } },
  };

  return { contextProps, active, indicator };
}
