// Anket oluşturucu: parçaların birleştirildiği yer (tasarım 5.1).
//
// Dosya haritası (editor/):
//   useEditorState  içerik durumu + soru/bölüm işlemleri     ops        saf liste işlemleri
//   useAutosave     otomatik kayıt, çakışma                  validate   "Kontrol et" kuralları
//   useEditorDnd    sürükle-bırak                            typeMeta   soru tiplerinin editör kaydı
//   useShortcuts    klavye kısayolları
//   TopBar · Palette (sol) · Canvas (orta) · SettingsPanel (sağ) · IssuesPanel · TemplatePickModal · DragChip
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { DndContext, DragOverlay } from '@dnd-kit/core';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, BookmarkPlus, CheckCircle2, Eye, Info } from 'lucide-react';
import { ApiError, surveysApi, type SurveyDraft } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Modal } from '@anket/ui';
import { can, useMe } from '../../auth';
import { qk, useSurveyMeta } from '../queries';
import { Canvas } from './Canvas';
import { DragChip } from './DragChip';
import { IssuesPanel } from './IssuesPanel';
import { LogicTab } from './LogicTab';
import { allQuestions } from './ops';
import { Palette } from './Palette';
import { PreviewModal } from './PreviewModal';
import { SaveTemplateModal } from './SaveTemplateModal';
import { SettingsPanel } from './SettingsPanel';
import { SettingsTab } from './SettingsTab';
import { TemplatePickModal } from './TemplatePickModal';
import { TopBar, type EditorTab } from './TopBar';
import { cloneQuestion, newQuestion } from './typeMeta';
import { useAutosave } from './useAutosave';
import { useEditorDnd } from './useEditorDnd';
import { useEditorState } from './useEditorState';
import { useShortcuts } from './useShortcuts';
import type { Issue } from './validate';
import './editor.css';

export function Editor({ initial, onReload }: { initial: SurveyDraft; onReload: () => void }) {
  const { t } = useTranslation('panel');
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data: me } = useMe();
  const { data: meta } = useSurveyMeta();

  const readOnly = initial.published; // yayındaki sürüm değiştirilemez
  const limits = meta ?? { thresholdFloor: 5, thresholdMax: 1000 }; // ayarlar yüklenene kadar varsayılan (K3)
  const s = useEditorState(initial, limits);
  const save = useAutosave(initial.id, s.content, initial.etag, !readOnly);
  const dnd = useEditorDnd(s);

  const [tab, setTab] = useState<EditorTab>('edit');
  const [showIssues, setShowIssues] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  // Çakışma penceresi kapatıldı mı (X/Esc): kapalıyken uyarı şeritte durur
  const [conflictKapandi, setConflictKapandi] = useState(false);
  const [uzerineYaziyor, setUzerineYaziyor] = useState(false);
  const uzerineYaz = async () => {
    setUzerineYaziyor(true);
    await save.overwrite();
    setUzerineYaziyor(false);
    setConflictKapandi(false);
  };

  useShortcuts(s.selectedId, !readOnly && tab === 'edit', {
    save: save.flush,
    preview: () => setPreviewOpen(true),
    duplicate: s.api.duplicate,
    remove: s.api.remove,
    moveBy: s.api.moveBy,
  });

  // Yayındaki sürümden yeni taslak: etag değişir → sayfa editörü sıfırdan kurar
  const newVersion = useMutation({
    mutationFn: () => surveysApi.newVersion(initial.id),
    onSuccess: (d) => qc.setQueryData(qk.survey(initial.id), d),
  });

  const errorCount = s.issues.filter((i) => i.level === 'error').length;

  // Gönderime geç: önce son değişiklikler kaydedilir, sonra yayınlanır (sürüm kilitlenir) ve gönderime geçilir
  const dispatchUrl = `/gonderimler/yeni?anket=${encodeURIComponent(initial.id)}`;
  const publish = useMutation({
    mutationFn: async (_goDispatch: boolean) => {
      if (!(await save.ensureSaved())) throw new ApiError(0, 'UNSAVED');
      return surveysApi.publish(initial.id);
    },
    onSuccess: (d, goDispatch) => {
      qc.invalidateQueries({ queryKey: qk.surveys });
      qc.setQueryData(qk.survey(initial.id), d);
      if (goDispatch) navigate(dispatchUrl);
      else {
        // Yalnız yayına alındı: editörde kal
        setPublishOpen(false);
        s.setToast({ text: t('editor.publish.done') });
      }
    },
  });
  function goToDispatch() {
    if (readOnly) navigate(dispatchUrl); // zaten yayında: doğrudan gönderime
    else setPublishOpen(true);
  }

  /** Kontrol et: sorun listesi Düzenle sekmesinin sağ panelinde açılır */
  function toggleIssues() {
    if (tab !== 'edit') {
      setTab('edit');
      setShowIssues(true);
    } else setShowIssues((v) => !v);
  }

  /** Sorun listesinde tıklanan soruna git */
  function goToIssue(i: Issue) {
    if (i.questionId) {
      s.setSelectedId(i.questionId);
      setShowIssues(false);
      requestAnimationFrame(() => document.getElementById(`qcard-${i.questionId}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
    } else if (i.sectionId) {
      document.getElementById(`sec-title-${i.sectionId}`)?.focus();
    } else if (i.code === 'THRESHOLD_RANGE' || i.code === 'REFRESH_LOW') {
      setShowIssues(false);
      setTab('settings'); // ayar sorunları Ayarlar sekmesinde düzeltilir
    }
  }

  return (
    <div className="editor">
      <TopBar
        title={s.content.title}
        onTitle={(title) => s.patch({ title })}
        status={initial.status}
        version={initial.version}
        published={readOnly}
        save={save}
        tab={tab}
        onTab={setTab}
        actions={
          <>
            <Button variant="ghost" size="sm" icon={Eye} onClick={() => setPreviewOpen(true)}>{t('editor.preview')}</Button>
            {can(me, 'template.save') && (
              <Button variant="ghost" size="sm" icon={BookmarkPlus} onClick={() => setTemplateOpen(true)} title={t('editor.saveTemplate')}>
                {t('editor.saveTemplateShort')}
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              icon={errorCount ? AlertTriangle : CheckCircle2}
              className={errorCount ? 'is-warn-text' : 'is-ok-text'}
              aria-pressed={showIssues}
              onClick={toggleIssues}
            >
              {errorCount ? t('editor.check', { count: errorCount }) : t('editor.ready')}
            </Button>
            {/* Sorun varken devre dışı; üzerine gelince neden yazar (devre dışı butonda ipucu çıkmadığı için sarmalayıcıda) */}
            <span title={errorCount ? t('editor.fixFirst', { count: errorCount }) : undefined}>
              <Button size="sm" icon={ArrowRight} disabled={errorCount > 0} onClick={goToDispatch}>{t('editor.toDispatch')}</Button>
            </span>
          </>
        }
      />

      {/* Pencere kapatıldıysa uyarı şeritte durur: kayıt kapalı, karar sonraya bırakıldı */}
      {save.status === 'conflict' && conflictKapandi && (
        <div className="ed-banner is-warn" role="alert">
          <AlertTriangle size={16} aria-hidden="true" />
          <span>{t('editor.conflict.banner')}</span>
          <Button size="sm" variant="secondary" loading={uzerineYaziyor} onClick={uzerineYaz}>{t('editor.conflict.overwrite')}</Button>
          <Button size="sm" onClick={onReload}>{t('editor.conflict.load')}</Button>
        </div>
      )}

      {/* Başkası kaydettiyse otomatik kayıt durur; kimsenin değişikliği habersiz silinmez */}
      <Modal
        open={save.status === 'conflict' && !conflictKapandi}
        title={t('editor.conflict.title')}
        onClose={() => setConflictKapandi(true)}
        closeLabel={t('common:actions.close')}
        width={480}
        footer={
          <>
            <Button variant="secondary" loading={uzerineYaziyor} onClick={uzerineYaz}>{t('editor.conflict.overwrite')}</Button>
            <Button onClick={onReload}>{t('editor.conflict.load')}</Button>
          </>
        }
      >
        <p className="modal-text">{t('editor.conflict.text')}</p>
      </Modal>

      {readOnly && (
        <div className="ed-banner" role="status">
          <Info size={16} aria-hidden="true" />
          <span>{t('editor.publishedBanner')}</span>
          <Button size="sm" loading={newVersion.isPending} onClick={() => newVersion.mutate()}>{t('editor.newVersion')}</Button>
        </div>
      )}

      {/* ---------- Düzenle sekmesi: üç panel ---------- */}
      {tab === 'edit' ? (
        <DndContext {...dnd.contextProps}>
          <div className="ed-body">
            <Palette
              tab={s.leftTab}
              onTab={s.setLeftTab}
              readOnly={readOnly}
              onAddType={(type) => s.addQuestionAt(newQuestion(type, t))}
              onAddLibrary={(q) => s.addQuestionAt(cloneQuestion(q))}
            />
            <Canvas
              sections={s.sections}
              welcomeText={s.content.welcomeText}
              thankYouText={s.content.thankYouText}
              privacy={s.content.settings.privacy}
              selectedId={s.selectedId}
              issuesByQuestion={s.issuesByQuestion}
              indicator={dnd.indicator}
              readOnly={readOnly}
              api={s.api}
            />
            {showIssues ? (
              <IssuesPanel issues={s.issues} onPick={goToIssue} onClose={() => setShowIssues(false)} />
            ) : (
              <SettingsPanel
                key={s.selectedId ?? 'none'}
                question={s.selected?.question ?? null}
                number={s.selectedNumber}
                allQuestions={allQuestions(s.sections)}
                privacy={s.content.settings.privacy}
                reportTags={meta?.reportTags ?? []}
                issues={s.selectedId ? s.issuesByQuestion.get(s.selectedId) ?? [] : []}
                readOnly={readOnly}
                onChange={(p) => s.selectedId && s.api.updateQuestion(s.selectedId, p)}
                onChangeType={(type) => s.selectedId && s.api.changeType(s.selectedId, type)}
                onSaveToBank={() => s.selectedId && s.api.saveToBank(s.selectedId)}
                onRemove={() => s.selectedId && s.api.remove(s.selectedId)}
              />
            )}
          </div>
          <DragOverlay dropAnimation={null}>{dnd.active && <DragChip data={dnd.active} sections={s.sections} />}</DragOverlay>
        </DndContext>
      ) : tab === 'logic' ? (
        <div className="ed-tabpane">
          <LogicTab
            sections={s.sections}
            onEdit={(id) => {
              setTab('edit');
              s.setSelectedId(id);
              requestAnimationFrame(() => document.getElementById(`qcard-${id}`)?.scrollIntoView({ block: 'center' }));
            }}
          />
        </div>
      ) : (
        <div className="ed-tabpane">
          <SettingsTab content={s.content} limits={limits} readOnly={readOnly} onChange={s.patch} />
        </div>
      )}

      {/* ---------- Bildirim ve pencereler ---------- */}
      {s.toast && (
        <div className="toast" role="status">
          <span>{s.toast.text}</span>
          {s.toast.undo && (
            <button type="button" className="toast__btn" onClick={() => { s.toast?.undo?.(); s.setToast(null); }}>
              {t('editor.toast.undo')}
            </button>
          )}
        </div>
      )}

      <Modal
        open={!!s.confirm}
        title={t(s.confirm?.kind === 'type' ? 'editor.confirmType.title' : 'editor.confirmSection.title')}
        onClose={() => s.setConfirm(null)}
        closeLabel={t('common:actions.close')}
        width={440}
        footer={
          <>
            <Button variant="secondary" onClick={() => s.setConfirm(null)}>{t('common:actions.cancel')}</Button>
            <Button variant="danger" onClick={s.confirmYes}>
              {t(s.confirm?.kind === 'type' ? 'editor.confirmType.ok' : 'editor.confirmSection.ok')}
            </Button>
          </>
        }
      >
        <p className="modal-text">
          {s.confirm?.kind === 'type'
            ? t('editor.confirmType.text', { type: t(`qtype.${s.confirm.type}`) })
            : s.confirm && t('editor.confirmSection.text', { count: s.confirm.count })}
        </p>
      </Modal>

      {/* Yayınlama onayı */}
      <Modal
        open={publishOpen}
        title={t('editor.publish.title')}
        onClose={() => setPublishOpen(false)}
        closeLabel={t('common:actions.close')}
        width={460}
        footer={
          <>
            <Button variant="secondary" onClick={() => setPublishOpen(false)}>{t('common:actions.cancel')}</Button>
            <Button variant="secondary" loading={publish.isPending && publish.variables === false} disabled={publish.isPending} onClick={() => publish.mutate(false)}>{t('editor.publish.only')}</Button>
            <Button loading={publish.isPending && publish.variables === true} disabled={publish.isPending} icon={ArrowRight} onClick={() => publish.mutate(true)}>{t('editor.publish.ok')}</Button>
          </>
        }
      >
        <p className="modal-text">{t('editor.publish.text')}</p>
        {publish.isError && (
          <p className="form-error" role="alert">
            {t(publish.error instanceof ApiError && publish.error.code === 'SURVEY_INVALID' ? 'editor.publish.invalid' : 'editor.publish.failed')}
          </p>
        )}
      </Modal>

      <SaveTemplateModal
        open={templateOpen}
        surveyId={initial.id}
        defaultName={s.content.title}
        defaultCategory={s.content.categoryId}
        ensureSaved={save.ensureSaved}
        onClose={() => setTemplateOpen(false)}
        onDone={() => {
          setTemplateOpen(false);
          s.setToast({ text: t('editor.toast.templateSaved') });
        }}
      />

      <PreviewModal open={previewOpen} content={s.content} onClose={() => setPreviewOpen(false)} />

      <TemplatePickModal open={s.templatesOpen} onClose={() => s.setTemplatesOpen(false)} onPick={s.addTemplateSections} />
    </div>
  );
}
