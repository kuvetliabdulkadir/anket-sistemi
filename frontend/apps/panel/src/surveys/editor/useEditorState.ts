// Editörün içerik durumu ve tüm soru/bölüm işlemleri.
// Bileşenler içeriği doğrudan değiştirmez; buradaki işlemleri (CanvasApi) çağırır.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { libraryApi, type DraftContent, type Question, type QuestionType, type Section, type SurveyDraft } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { qk } from '../queries';
import type { CanvasApi } from './Canvas';
import {
  addSection, allQuestions, appendSections, cloneSections, duplicateQuestion, duplicateSection, findQuestion,
  insertQuestion, moveBy, moveQuestion, moveSection, removeQuestion, removeSection, updateQuestion, updateSection,
  type Target,
} from './ops';
import { TYPE_META, changeType, newQuestion } from './typeMeta';
import { findIssues, type Issue, type Limits } from './validate';

/** Onay bekleyen işlem */
export type Confirm =
  | { kind: 'type'; id: string; type: QuestionType }
  | { kind: 'section'; id: string; count: number };

/** Alttaki bildirim (6 sn); "Geri al" isteğe bağlı */
export interface Toast {
  text: string;
  undo?: () => void;
}

const pick = (d: SurveyDraft): DraftContent => ({
  title: d.title, subtitle: d.subtitle, categoryId: d.categoryId, welcomeText: d.welcomeText,
  thankYouText: d.thankYouText, settings: d.settings, sections: d.sections,
});

export function useEditorState(initial: SurveyDraft, limits?: Limits) {
  const { t } = useTranslation('panel');
  const qc = useQueryClient();

  const [content, setContent] = useState<DraftContent>(() => pick(initial));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [leftTab, setLeftTab] = useState<'types' | 'bank'>('types');
  const [templatesOpen, setTemplatesOpen] = useState(false);

  const sections = content.sections;

  /* --- Kontrol sonuçları --- */
  const issues = useMemo(() => findIssues(content, limits), [content, limits]);
  const issuesByQuestion = useMemo(() => {
    const m = new Map<string, Issue[]>();
    issues.forEach((i) => i.questionId && m.set(i.questionId, [...(m.get(i.questionId) ?? []), i]));
    return m;
  }, [issues]);

  /* --- Yardımcılar --- */
  const edit = useCallback((fn: (s: Section[]) => Section[]) => setContent((c) => ({ ...c, sections: fn(c.sections) })), []);
  const patch = useCallback((p: Partial<DraftContent>) => setContent((c) => ({ ...c, ...p })), []);

  // Bildirim 6 sn sonra kaybolur
  useEffect(() => {
    if (!toast) return;
    const h = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(h);
  }, [toast]);

  // Yeni eklenen sorunun metnine odaklan ve görünür yap
  useEffect(() => {
    if (!focusId) return;
    const el = document.getElementById(`qtext-${focusId}`);
    el?.focus();
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setFocusId(null);
  }, [focusId, sections]);

  /** Soruyu ekler. Hedef yoksa seçili sorunun altına / son bölümün sonuna; bölüm yoksa "Bölüm 1" açılır. */
  const addQuestionAt = useCallback(
    (q: Question, target?: Target | 'new') => {
      setContent((c) => {
        let secs = c.sections;
        let tg: Target;
        if (!secs.length || target === 'new') {
          const r = addSection(secs, t('editor.defaultSection', { n: secs.length + 1 }));
          secs = r.sections;
          tg = { sectionId: r.id, index: 0 };
        } else if (target) {
          tg = target;
        } else {
          const f = selectedId ? findQuestion(secs, selectedId) : null;
          const last = secs[secs.length - 1];
          tg = f ? { sectionId: f.section.id, index: f.i + 1 } : { sectionId: last.id, index: last.questions.length };
        }
        return { ...c, sections: insertQuestion(secs, q, tg) };
      });
      setSelectedId(q.id);
      setFocusId(q.id);
    },
    [selectedId, t],
  );

  /** Siler ve "Geri al" bildirimi gösterir */
  const removeWithUndo = useCallback(
    (id: string) => {
      const f = findQuestion(sections, id);
      if (!f) return;
      edit((s) => removeQuestion(s, id));
      if (selectedId === id) setSelectedId(null);
      setToast({
        text: t('editor.toast.removed'),
        undo: () =>
          edit((s) => {
            const sec = s.find((x) => x.id === f.section.id) ?? s[s.length - 1];
            return sec ? insertQuestion(s, f.question, { sectionId: sec.id, index: f.i }) : s;
          }),
      });
    },
    [sections, selectedId, edit, t],
  );

  const applyType = useCallback((id: string, type: QuestionType) => edit((s) => updateQuestion(s, id, (q) => changeType(q, type, t))), [edit, t]);

  /** Tip değişikliği: seçenek/satır/alan kaybı olacaksa önce onay ister */
  const requestType = useCallback(
    (id: string, type: QuestionType) => {
      const q = findQuestion(sections, id)?.question;
      if (!q || q.type === type) return;
      const loses = !TYPE_META[q.type].compatible.includes(type) && !!(q.options?.length || q.rows?.length || q.fields?.length);
      if (loses) setConfirm({ kind: 'type', id, type });
      else applyType(id, type);
    },
    [sections, applyType],
  );

  const saveToBank = useCallback(
    async (id: string) => {
      const q = findQuestion(sections, id)?.question;
      if (!q) return;
      try {
        await libraryApi.create(q);
        qc.invalidateQueries({ queryKey: qk.library });
        setToast({ text: t('editor.toast.bankSaved') });
      } catch {
        setToast({ text: t('editor.toast.bankFailed') });
      }
    },
    [sections, qc, t],
  );

  /** Onay penceresinde "Evet" */
  const confirmYes = () => {
    if (confirm?.kind === 'type') applyType(confirm.id, confirm.type);
    if (confirm?.kind === 'section') {
      edit((s) => removeSection(s, confirm.id));
      setSelectedId(null);
    }
    setConfirm(null);
  };

  const addTemplateSections = (secs: Section[]) => {
    edit((s) => appendSections(s, cloneSections(secs)));
    setTemplatesOpen(false);
    setToast({ text: t('editor.toast.templateAdded') });
  };

  /* --- Tuvalin ve panellerin çağırdığı işlemler --- */
  const api: CanvasApi = {
    select: setSelectedId,
    updateQuestion: (id, p) => edit((s) => updateQuestion(s, id, p)),
    duplicate: (id) => {
      const r = duplicateQuestion(sections, id);
      if (!r) return;
      edit(() => r.sections);
      setSelectedId(r.newId);
    },
    remove: removeWithUndo,
    moveBy: (id, d) => edit((s) => moveBy(s, id, d)),
    moveToSection: (id, sectionId) =>
      edit((s) => moveQuestion(s, id, { sectionId, index: s.find((x) => x.id === sectionId)?.questions.length ?? 0 })),
    changeType: requestType,
    saveToBank,
    insertType: (type, target) => addQuestionAt(newQuestion(type, t), target),
    renameSection: (id, title) => edit((s) => updateSection(s, id, title)),
    duplicateSection: (id) => edit((s) => duplicateSection(s, id, t('editor.copySuffix'))),
    removeSection: (id) => {
      const count = sections.find((s) => s.id === id)?.questions.length ?? 0;
      if (count) setConfirm({ kind: 'section', id, count });
      else edit((s) => removeSection(s, id));
    },
    moveSection: (id, d) => edit((s) => moveSection(s, id, d)),
    addSection: () => edit((s) => addSection(s, t('editor.defaultSection', { n: s.length + 1 })).sections),
    setWelcome: (welcomeText) => patch({ welcomeText }),
    setThanks: (thankYouText) => patch({ thankYouText }),
    openTemplates: () => setTemplatesOpen(true),
    openBank: () => setLeftTab('bank'),
  };

  const selected = selectedId ? findQuestion(sections, selectedId) : null;
  const selectedNumber = selected ? allQuestions(sections).indexOf(selected.question) + 1 : 0;

  return {
    content, patch, edit, sections,
    issues, issuesByQuestion,
    selectedId, setSelectedId, selected, selectedNumber,
    confirm, setConfirm, confirmYes,
    toast, setToast,
    leftTab, setLeftTab,
    templatesOpen, setTemplatesOpen, addTemplateSections,
    addQuestionAt, api,
  };
}

export type EditorState = ReturnType<typeof useEditorState>;
