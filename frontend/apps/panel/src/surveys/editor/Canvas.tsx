// Orta tuval (tasarım 5.1): karşılama kartı, bölümler, soru kartları, teşekkür kartı.
// Sürükle-bırak: kartlar tutamaktan tutulur; bırakılacak yer 2px altın çizgiyle gösterilir.
import { useDraggable, useDroppable } from '@dnd-kit/core';
import {
  AlertTriangle, ArrowDown, ArrowUp, BookmarkPlus, Copy, FolderInput, GitBranch, GripVertical,
  LayoutTemplate, Library, ListPlus, Pencil, Plus, Replace, Trash2,
} from 'lucide-react';
import type { PrivacyMode, Question, QuestionType, Section } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { getTypeDef } from '@anket/survey-renderer';
import { Button, EmptyState } from '@anket/ui';
import { AutoTextarea, InlineOptions } from './fields';
import { Menu, type MenuItem } from './Menu';
import type { Target } from './ops';
import type { DragData } from './Palette';
import { TYPE_META, TYPES } from './typeMeta';
import type { Issue } from './validate';

/** Tuvalin üst bileşenden aldığı işlemler */
export interface CanvasApi {
  select: (id: string | null) => void;
  updateQuestion: (id: string, patch: Partial<Question>) => void;
  duplicate: (id: string) => void;
  remove: (id: string) => void;
  moveBy: (id: string, delta: -1 | 1) => void;
  moveToSection: (id: string, sectionId: string) => void;
  changeType: (id: string, type: QuestionType) => void;
  saveToBank: (id: string) => void;
  insertType: (type: QuestionType, target: Target) => void;
  renameSection: (id: string, title: string) => void;
  duplicateSection: (id: string) => void;
  removeSection: (id: string) => void;
  moveSection: (id: string, delta: -1 | 1) => void;
  addSection: () => void;
  setWelcome: (text: string) => void;
  setThanks: (text: string) => void;
  openTemplates: () => void;
  openBank: () => void;
}

/** Bırakma göstergesi: hangi kartın üstüne/altına, ya da hangi bölümün sonuna */
export interface DropIndicator {
  overId: string; // "q:<id>" veya "end:<bölüm>"
  after: boolean;
}

interface Props {
  sections: Section[];
  welcomeText: string;
  thankYouText: string;
  privacy: PrivacyMode;
  selectedId: string | null;
  issuesByQuestion: Map<string, Issue[]>;
  indicator: DropIndicator | null;
  readOnly: boolean;
  api: CanvasApi;
}

export function Canvas({ sections, welcomeText, thankYouText, privacy, selectedId, issuesByQuestion, indicator, readOnly, api }: Props) {
  const { t } = useTranslation('panel');
  // Sorular bölümler boyunca sürekli numaralanır: her bölümün ilk numarası
  const starts = sections.map((_, i) => sections.slice(0, i).reduce((a, s) => a + s.questions.length, 0));
  const empty = sections.every((s) => s.questions.length === 0);

  return (
    <div className="ed-canvas" onClick={() => api.select(null)}>
      <div className="ed-canvas__inner">
        <TextCard
          label={t('editor.welcome')}
          value={welcomeText}
          placeholder={t('editor.welcomePlaceholder')}
          readOnly={readOnly}
          onChange={api.setWelcome}
        />

        {sections.length === 0 ? (
          <EmptyDrop indicator={indicator} readOnly={readOnly} api={api} />
        ) : (
          sections.map((s, si) => (
            <SectionBlock
              key={s.id}
              section={s}
              index={si}
              total={sections.length}
              startNumber={starts[si]}
              privacy={privacy}
              selectedId={selectedId}
              issuesByQuestion={issuesByQuestion}
              indicator={indicator}
              readOnly={readOnly}
              api={api}
              sections={sections}
            />
          ))
        )}

        {sections.length > 0 && empty && !readOnly && (
          <div className="ed-hint-row">
            <Button variant="ghost" size="sm" icon={LayoutTemplate} onClick={(e) => { e.stopPropagation(); api.openTemplates(); }}>{t('editor.fromTemplate')}</Button>
            <Button variant="ghost" size="sm" icon={Library} onClick={(e) => { e.stopPropagation(); api.openBank(); }}>{t('editor.fromBank')}</Button>
          </div>
        )}

        {!readOnly && (
          <Button variant="secondary" icon={ListPlus} className="ed-add-section" onClick={(e) => { e.stopPropagation(); api.addSection(); }}>
            {t('editor.addSection')}
          </Button>
        )}

        <TextCard
          label={t('editor.thanks')}
          value={thankYouText}
          placeholder={t('editor.thanksPlaceholder')}
          readOnly={readOnly}
          onChange={api.setThanks}
        />
      </div>
    </div>
  );
}

/* ---------- Karşılama / teşekkür kartı (düz metin, satır sonu serbest) ---------- */

function TextCard({ label, value, placeholder, readOnly, onChange }: {
  label: string; value: string; placeholder: string; readOnly: boolean; onChange: (v: string) => void;
}) {
  return (
    <div className="ed-textcard" onClick={(e) => e.stopPropagation()}>
      <span className="ed-textcard__label">{label}</span>
      <AutoTextarea
        className="ed-plain"
        value={value}
        placeholder={placeholder}
        readOnly={readOnly}
        maxLength={1000}
        aria-label={label}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

/* ---------- Hiç bölüm yokken: boş durum (aynı zamanda bırakma alanı) ---------- */

function EmptyDrop({ indicator, readOnly, api }: { indicator: DropIndicator | null; readOnly: boolean; api: CanvasApi }) {
  const { t } = useTranslation('panel');
  const { setNodeRef } = useDroppable({ id: 'end:__new', disabled: readOnly });
  return (
    <div ref={setNodeRef} className={'ed-empty' + (indicator?.overId === 'end:__new' ? ' is-over' : '')}>
      <EmptyState
        icon={ListPlus}
        title={t('editor.emptyTitle')}
        text={t('editor.emptyText')}
        action={
          !readOnly && (
            <div className="ed-hint-row">
              <Button variant="secondary" size="sm" icon={LayoutTemplate} onClick={(e) => { e.stopPropagation(); api.openTemplates(); }}>{t('editor.fromTemplate')}</Button>
              <Button variant="secondary" size="sm" icon={Library} onClick={(e) => { e.stopPropagation(); api.openBank(); }}>{t('editor.fromBank')}</Button>
            </div>
          )
        }
      />
    </div>
  );
}

/* ---------- Bölüm ---------- */

interface SectionProps {
  section: Section;
  sections: Section[];
  index: number;
  total: number;
  startNumber: number;
  privacy: PrivacyMode;
  selectedId: string | null;
  issuesByQuestion: Map<string, Issue[]>;
  indicator: DropIndicator | null;
  readOnly: boolean;
  api: CanvasApi;
}

function SectionBlock({ section, sections, index, total, startNumber, privacy, selectedId, issuesByQuestion, indicator, readOnly, api }: SectionProps) {
  const { t } = useTranslation('panel');
  const endId = `end:${section.id}`;
  const { setNodeRef } = useDroppable({ id: endId, disabled: readOnly });
  const titleId = `sec-title-${section.id}`;

  const menu: MenuItem[] = [
    { label: t('editor.sec.rename'), icon: Pencil, onSelect: () => document.getElementById(titleId)?.focus() },
    { label: t('editor.sec.duplicate'), icon: Copy, onSelect: () => api.duplicateSection(section.id) },
    { label: t('editor.sec.moveUp'), icon: ArrowUp, disabled: index === 0, onSelect: () => api.moveSection(section.id, -1) },
    { label: t('editor.sec.moveDown'), icon: ArrowDown, disabled: index === total - 1, onSelect: () => api.moveSection(section.id, 1) },
    { label: t('editor.sec.remove'), icon: Trash2, danger: true, onSelect: () => api.removeSection(section.id) },
  ];

  return (
    <section className="ed-section" aria-labelledby={titleId}>
      <header className="ed-section__head" onClick={(e) => e.stopPropagation()}>
        <span className="ed-section__no">{t('editor.sectionNo', { n: index + 1 })}</span>
        <input
          id={titleId}
          className="ed-section__title"
          value={section.title}
          readOnly={readOnly}
          maxLength={120}
          placeholder={t('editor.sectionPlaceholder')}
          aria-label={t('editor.sectionTitle', { n: index + 1 })}
          onChange={(e) => api.renameSection(section.id, e.target.value)}
        />
        {!readOnly && <Menu label={t('editor.sec.menu')} items={menu} backLabel={t('common:actions.back')} />}
      </header>

      <div className="ed-section__list">
        {section.questions.map((q, i) => (
          <div key={q.id}>
            {i > 0 && !readOnly && <InsertLine target={{ sectionId: section.id, index: i }} api={api} />}
            <QuestionBlock
              question={q}
              number={startNumber + i + 1}
              privacy={privacy}
              selected={selectedId === q.id}
              issues={issuesByQuestion.get(q.id) ?? []}
              indicator={indicator?.overId === `q:${q.id}` ? (indicator.after ? 'after' : 'before') : null}
              readOnly={readOnly}
              sections={sections}
              sectionId={section.id}
              api={api}
            />
          </div>
        ))}
      </div>

      {/* Bölüm sonu: bırakma alanı + "Soru ekle" */}
      <div ref={setNodeRef} className={'ed-section__end' + (indicator?.overId === endId ? ' is-over' : '')}>
        {!readOnly && (
          <Menu
            label={t('editor.addQuestion')}
            align="left"
            backLabel={t('common:actions.back')}
            trigger={<span className="ed-addq"><Plus size={16} />{t('editor.addQuestion')}</span>}
            items={typeMenu(t, (type) => api.insertType(type, { sectionId: section.id, index: section.questions.length }))}
          />
        )}
      </div>
    </section>
  );
}

/** Tip listesi menüsü (araya ekle, soru ekle) */
function typeMenu(t: (k: string) => string, onPick: (type: QuestionType) => void): MenuItem[] {
  return TYPES.map((type) => ({ label: t(`qtype.${type}`), icon: TYPE_META[type].icon, onSelect: () => onPick(type) }));
}

/** Kartlar arasında üzerine gelince çıkan "+" çizgisi: araya soru ekle */
function InsertLine({ target, api }: { target: Target; api: CanvasApi }) {
  const { t } = useTranslation('panel');
  return (
    <div className="ed-insert" onClick={(e) => e.stopPropagation()}>
      <Menu
        label={t('editor.insertHere')}
        align="left"
        backLabel={t('common:actions.back')}
        trigger={<Plus size={14} />}
        items={typeMenu(t, (type) => api.insertType(type, target))}
      />
    </div>
  );
}

/* ---------- Soru kartı ---------- */

interface QuestionProps {
  question: Question;
  number: number;
  privacy: PrivacyMode;
  selected: boolean;
  issues: Issue[];
  indicator: 'before' | 'after' | null;
  readOnly: boolean;
  sections: Section[];
  sectionId: string;
  api: CanvasApi;
}

function QuestionBlock({ question: q, number, privacy, selected, issues, indicator, readOnly, sections, sectionId, api }: QuestionProps) {
  const { t } = useTranslation('panel');
  const drag = useDraggable({ id: `q:${q.id}`, data: { kind: 'question', id: q.id } satisfies DragData, disabled: readOnly });
  const drop = useDroppable({ id: `q:${q.id}`, disabled: readOnly });
  const meta = TYPE_META[q.type];
  const def = getTypeDef(q.type);

  const others = sections.filter((s) => s.id !== sectionId);
  const menu: MenuItem[] = [
    { label: t('editor.q.duplicate'), icon: Copy, hint: 'Ctrl+D', onSelect: () => api.duplicate(q.id) },
    { label: t('editor.q.moveUp'), icon: ArrowUp, hint: 'Alt+↑', onSelect: () => api.moveBy(q.id, -1) },
    { label: t('editor.q.moveDown'), icon: ArrowDown, hint: 'Alt+↓', onSelect: () => api.moveBy(q.id, 1) },
    {
      label: t('editor.q.moveToSection'), icon: FolderInput, disabled: !others.length,
      items: others.map((s) => ({ label: s.title || t('editor.sectionPlaceholder'), onSelect: () => api.moveToSection(q.id, s.id) })),
    },
    {
      label: t('editor.q.changeType'), icon: Replace,
      items: TYPES.filter((ty) => ty !== q.type).map((ty) => ({
        label: t(`qtype.${ty}`), icon: TYPE_META[ty].icon, onSelect: () => api.changeType(q.id, ty),
      })),
    },
    { label: t('editor.q.saveToBank'), icon: BookmarkPlus, onSelect: () => api.saveToBank(q.id) },
    { label: t('editor.q.remove'), icon: Trash2, danger: true, hint: 'Delete', onSelect: () => api.remove(q.id) },
  ];

  const hasError = issues.some((i) => i.level === 'error');

  return (
    <article
      ref={(el) => {
        drag.setNodeRef(el);
        drop.setNodeRef(el);
      }}
      id={`qcard-${q.id}`}
      className={
        'ed-q' + (selected ? ' is-selected' : '') + (drag.isDragging ? ' is-dragging' : '') +
        (indicator ? ` drop-${indicator}` : '')
      }
      onClick={(e) => {
        e.stopPropagation();
        api.select(q.id);
      }}
      onFocus={() => api.select(q.id)}
      aria-label={t('editor.questionN', { n: number })}
    >
      <div className="ed-q__head">
        {!readOnly && (
          <button
            type="button"
            className="ed-q__handle"
            {...drag.attributes}
            {...drag.listeners}
            aria-label={t('editor.dnd.handle', { n: number })}
            aria-roledescription={t('editor.dnd.cardRole')}
          >
            <GripVertical size={16} />
          </button>
        )}
        <span className="ed-q__no">{number}.</span>
        <AutoTextarea
          id={`qtext-${q.id}`}
          className="ed-plain ed-q__text"
          value={q.text}
          readOnly={readOnly}
          maxLength={500}
          placeholder={t('editor.questionPlaceholder')}
          aria-label={t('editor.questionText', { n: number })}
          onChange={(e) => api.updateQuestion(q.id, { text: e.target.value })}
        />
        <span className="ed-q__icons">
          <span className="ed-q__type" title={t(`qtype.${q.type}`)}>
            <meta.icon size={13} />
            {t(`qtype.${q.type}`)}
          </span>
          {q.required && <span className="ed-q__req" title={t('editor.requiredMark')} aria-label={t('editor.requiredMark')}>*</span>}
          {!!q.logic?.rules.length && (
            <span className="ed-q__logic" title={t('editor.hasLogic')}><GitBranch size={16} aria-label={t('editor.hasLogic')} /></span>
          )}
          {issues.length > 0 && (
            <span className={hasError ? 'ed-q__err' : 'ed-q__warn'} title={t('editor.hasIssues', { count: issues.length })}>
              <AlertTriangle size={16} aria-label={t('editor.hasIssues', { count: issues.length })} />
            </span>
          )}
          {!readOnly && <Menu label={t('editor.q.menu')} items={menu} backLabel={t('common:actions.back')} />}
        </span>
      </div>

      {q.description && <p className="ed-q__desc">{q.description}</p>}

      <div className="ed-q__body">
        {meta.card === 'options' ? (
          <InlineOptions
            options={q.options ?? []}
            readOnly={readOnly}
            otherRow={q.allowOther}
            marker={q.type === 'multi' ? 'check' : q.type === 'single' ? 'radio' : 'number'}
            onChange={(options) => api.updateQuestion(q.id, { options })}
          />
        ) : def ? (
          // Doldurma bileşeninin kendisi, etkileşimsiz (kişi ne görecekse o)
          <div className="ed-preview" inert>
            <def.Component question={q} value={null} other="" privacy={privacy} invalid={false} onChange={() => {}} onOtherChange={() => {}} />
          </div>
        ) : (
          <p className="form-error">{t('editor.unknownType')}</p>
        )}
      </div>
    </article>
  );
}
