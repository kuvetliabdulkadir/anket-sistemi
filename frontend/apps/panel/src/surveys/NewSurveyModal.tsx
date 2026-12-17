// Yeni anket penceresi (tasarım 5.1, K12): kaynak seç → (şablon / kopya / Excel) → ad + kategori → editör.
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Copy, Download, FilePlus2, FileSpreadsheet, LayoutTemplate, Upload, type LucideIcon } from 'lucide-react';
import {
  ApiError, QUESTION_IMPORT_SAMPLE_URL, surveysApi,
  type Category, type ImportPreview, type ReportAccess, type ReportAccessMode, type SurveySource,
} from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Badge, Button, EmptyState, Field, Modal, Skeleton } from '@anket/ui';
import { parseCsv } from '../lib/sheetReader';
import { buildXlsx, downloadBlob } from '../lib/xlsx';
import { CategoryPicker } from './CategoryPicker';
import { qk, useCategories, useMySurveys, useTemplates } from './queries';
import { ReportAccessDrawer } from './reportAccess/ReportAccessDrawer';
import { ReportAccessModeField } from './reportAccess/ReportAccessModeField';
import { StatusBadge } from './StatusBadge';

type Step = 'source' | 'template' | 'copy' | 'import' | 'details';

export function NewSurveyModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation('panel');
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [step, setStep] = useState<Step>('source');
  const [source, setSource] = useState<SurveySource>({ kind: 'blank' });
  const [title, setTitle] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [titleError, setTitleError] = useState('');
  const [reportAccess, setReportAccess] = useState<ReportAccessMode>('standard');
  // Özel erişimde anket oluşunca kişi seçimi çekmecesi açılır; kapanınca editöre geçilir
  const [accessFor, setAccessFor] = useState<string | null>(null);

  function reset() {
    setStep('source');
    setSource({ kind: 'blank' });
    setTitle('');
    setCategoryId(null);
    setTitleError('');
    setReportAccess('standard');
    create.reset();
  }
  function close() {
    reset();
    onClose();
  }

  /** Kaynak belli olunca ad + kategori adımına geç (ön dolu) */
  function toDetails(src: SurveySource, presetTitle = '', presetCategory: string | null = null) {
    setSource(src);
    setTitle(presetTitle);
    setCategoryId(presetCategory);
    setStep('details');
  }

  const create = useMutation({
    mutationFn: () => surveysApi.create({ title: title.trim(), categoryId, source, reportAccess }),
    onSuccess: ({ id }) => {
      qc.invalidateQueries({ queryKey: qk.surveys });
      if (reportAccess === 'restricted') {
        setAccessFor(id);
        return;
      }
      close();
      navigate(`/anketler/${id}/duzenle`);
    },
  });

  function submit() {
    if (!title.trim()) return setTitleError(t('newSurvey.titleRequired'));
    create.mutate();
  }

  const back = () => setStep(step === 'details' && source.kind !== 'blank' ? (source.kind as Step) : 'source');

  function accessDone() {
    const id = accessFor;
    setAccessFor(null);
    close();
    navigate(`/anketler/${id}/duzenle`);
  }

  return (
    <>
    <ReportAccessDrawer surveyId={accessFor ?? ''} open={!!accessFor} current={YENI_OZEL} onClose={accessDone} />
    <Modal
      open={open && !accessFor}
      title={t('newSurvey.title')}
      onClose={close}
      closeLabel={t('common:actions.close')}
      width={step === 'source' ? 640 : 600}
      footer={
        step === 'source' ? (
          <Button variant="secondary" onClick={close}>{t('common:actions.cancel')}</Button>
        ) : (
          <>
            <Button variant="ghost" onClick={back}>{t('common:actions.back')}</Button>
            <span className="spacer" />
            <Button variant="secondary" onClick={close}>{t('common:actions.cancel')}</Button>
            {step === 'details' && (
              <Button loading={create.isPending} onClick={submit}>{t('newSurvey.create')}</Button>
            )}
          </>
        )
      }
    >
      {step === 'source' && <SourceStep onPick={(s) => (s === 'blank' ? toDetails({ kind: 'blank' }) : setStep(s))} />}
      {step === 'template' && (
        <TemplateStep onPick={(tpl) => toDetails({ kind: 'template', templateId: tpl.id }, tpl.name, tpl.categoryId)} />
      )}
      {step === 'copy' && (
        <CopyStep
          onPick={(s) => toDetails({ kind: 'copy', surveyId: s.id }, t('newSurvey.copyTitle', { title: s.title }), s.categoryId)}
        />
      )}
      {step === 'import' && (
        <ImportStep onDone={(p) => toDetails({ kind: 'import', importId: p.importId }, p.fileName.replace(/\.[^.]+$/, ''))} />
      )}
      {step === 'details' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <Field label={t('newSurvey.name')} htmlFor="ns-title" error={titleError}>
            <input
              id="ns-title"
              className="ui-input"
              value={title}
              maxLength={120}
              autoFocus
              placeholder={t('newSurvey.namePlaceholder')}
              onChange={(e) => {
                setTitle(e.target.value);
                setTitleError('');
              }}
            />
          </Field>
          <Field label={t('newSurvey.category')} htmlFor="ns-cat" hint={t('newSurvey.categoryHint')}>
            <CategoryPicker id="ns-cat" value={categoryId} onChange={setCategoryId} />
          </Field>
          <ReportAccessModeField name="ns-access" value={reportAccess} onChange={setReportAccess} />
          {reportAccess === 'restricted' && <p className="muted small">{t('newSurvey.reportAccessHint')}</p>}
          {create.isError && <p className="form-error" role="alert">{t('newSurvey.createError')}</p>}
        </form>
      )}
    </Modal>
    </>
  );
}

const YENI_OZEL: ReportAccess = { mode: 'restricted', viewers: [] };

/* ---------- 1. Kaynak seçimi ---------- */

// Excel'den soru aktarma ERTELENDİ (Faz 2 / 2.8, 19 Kasım): soru bankası yeterli görüldü.
// Kod duruyor; açmak için true yap ve sunucuda 'import' kaynağını yaz.
const EXCEL_SORU_AKTARMA = false;

function SourceStep({ onPick }: { onPick: (s: 'blank' | 'template' | 'copy' | 'import') => void }) {
  const { t } = useTranslation('panel');
  type Item = { key: 'blank' | 'template' | 'copy' | 'import'; icon: LucideIcon };
  const items = ([
    { key: 'blank', icon: FilePlus2 },
    { key: 'template', icon: LayoutTemplate },
    { key: 'copy', icon: Copy },
    { key: 'import', icon: FileSpreadsheet },
  ] satisfies Item[] as Item[]).filter((i) => i.key !== 'import' || EXCEL_SORU_AKTARMA);
  return (
    <div className="source-grid">
      {items.map(({ key, icon: Icon }) => (
        <button key={key} type="button" className="source-card" onClick={() => onPick(key)}>
          <span className="source-card__icon"><Icon size={20} /></span>
          <span className="source-card__title">{t(`newSurvey.source.${key}`)}</span>
          <span className="source-card__text">{t(`newSurvey.source.${key}Text`)}</span>
        </button>
      ))}
    </div>
  );
}

/* ---------- 2a. Şablon seçimi (Şablonlar ekranı 4. adımda gelir; burada kısa liste) ---------- */

function TemplateStep({ onPick }: { onPick: (tpl: { id: string; name: string; categoryId: string | null }) => void }) {
  const { t } = useTranslation('panel');
  const { data, isLoading } = useTemplates();
  const { data: cats = [] } = useCategories();
  if (isLoading) return <ListSkeleton />;
  if (!data?.length) return <EmptyState icon={LayoutTemplate} title={t('templates.emptyCorporate')} text={t('templates.pickerHint')} />;
  return (
    <ul className="pick-list">
      {data?.map((tpl) => (
        <li key={tpl.id}>
          <button type="button" className="pick-row" onClick={() => onPick(tpl)}>
            <CatStripe cat={cats.find((c) => c.id === tpl.categoryId)} />
            <span className="pick-row__main">
              <span className="pick-row__title">{tpl.name}</span>
              <span className="pick-row__text">{tpl.description}</span>
              <span className="pick-row__meta">
                {t('newSurvey.tplMeta', { count: tpl.questionCount, minutes: tpl.estimatedMinutes })}
                {tpl.scope === 'mine' && <Badge>{t('newSurvey.mine')}</Badge>}
              </span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/* ---------- 2b. Önceki anketimden kopyala (yalnız kendi anketleri) ---------- */

function CopyStep({ onPick }: { onPick: (s: { id: string; title: string; categoryId: string | null }) => void }) {
  const { t } = useTranslation('panel');
  const { data, isLoading } = useMySurveys();
  const { data: cats = [] } = useCategories();
  if (isLoading) return <ListSkeleton />;
  if (!data?.length) return <EmptyState icon={Copy} title={t('newSurvey.copyEmpty')} />;
  return (
    <>
      <p className="muted step-note">{t('newSurvey.copyNote')}</p>
      <ul className="pick-list">
        {data.map((s) => (
          <li key={s.id}>
            <button type="button" className="pick-row" onClick={() => onPick(s)}>
              <CatStripe cat={cats.find((c) => c.id === s.categoryId)} />
              <span className="pick-row__main">
                <span className="pick-row__title">{s.title}</span>
                <span className="pick-row__meta">
                  <StatusBadge status={s.status} />
                  {t('newSurvey.questionCount', { count: s.questionCount })}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

/* ---------- 2c. Excel'den içe aktar ---------- */

function ImportStep({ onDone }: { onDone: (p: ImportPreview) => void }) {
  const { t } = useTranslation('panel');
  const [preview, setPreview] = useState<ImportPreview | null>(null);

  const upload = useMutation({ mutationFn: surveysApi.importQuestions, onSuccess: setPreview });
  const errCode = upload.error instanceof ApiError ? upload.error.code : null;

  // Örnek dosya: sunucudan CSV içerik gelir; istenen biçime göre .xlsx ya da .csv indirilir
  async function downloadSample(format: 'xlsx' | 'csv') {
    const res = await fetch(QUESTION_IMPORT_SAMPLE_URL, { credentials: 'include' });
    const text = (await res.text()).replace(/^﻿/, ''); // baştaki BOM'u at
    if (format === 'xlsx') {
      downloadBlob(buildXlsx([{ name: 'Sorular', rows: parseCsv(text) }]), 'soru-sablonu.xlsx');
      return;
    }
    const url = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'soru-sablonu.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  if (preview) {
    return (
      <div className="import-preview">
        <p>
          <strong>{preview.fileName}</strong>
          {' · '}
          {t('newSurvey.importSummary', { sections: preview.sectionCount, count: preview.questionCount })}
        </p>
        <table className="mini-table">
          <thead>
            <tr><th>{t('newSurvey.colSection')}</th><th>{t('newSurvey.colQuestion')}</th><th>{t('newSurvey.colType')}</th></tr>
          </thead>
          <tbody>
            {preview.sample.map((r, i) => (
              <tr key={i}><td>{r.section}</td><td>{r.text}</td><td>{t(`qtype.${r.type}`)}</td></tr>
            ))}
          </tbody>
        </table>
        {preview.questionCount > preview.sample.length && (
          <p className="muted">{t('newSurvey.importMore', { count: preview.questionCount - preview.sample.length })}</p>
        )}
        {preview.errors.length > 0 && (
          <div className="import-errors" role="status">
            <p className="import-errors__title">{t('newSurvey.importErrors', { count: preview.errors.length })}</p>
            <ul>
              {preview.errors.map((e) => (
                <li key={e.row}>{t(`newSurvey.importError.${e.code}`, { row: e.row, value: e.value ?? '' })}</li>
              ))}
            </ul>
          </div>
        )}
        <div className="import-preview__actions">
          <Button variant="secondary" onClick={() => setPreview(null)}>{t('newSurvey.importOther')}</Button>
          <Button onClick={() => onDone(preview)}>{t('newSurvey.importContinue')}</Button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <p className="muted step-note">{t('newSurvey.importNote')}</p>
      <div className="import-sample">
        <span className="muted small">{t('newSurvey.importSample')}:</span>
        <Button variant="secondary" size="sm" icon={Download} onClick={() => downloadSample('xlsx')}>Excel (.xlsx)</Button>
        <Button variant="secondary" size="sm" icon={Download} onClick={() => downloadSample('csv')}>CSV</Button>
      </div>
      <label className={'dropzone' + (upload.isPending ? ' is-busy' : '')}>
        <Upload size={24} aria-hidden="true" />
        <span>{upload.isPending ? t('newSurvey.importReading') : t('newSurvey.importPick')}</span>
        <span className="muted">{t('newSurvey.importFormats')}</span>
        <input
          type="file"
          className="sr-only"
          accept=".xlsx,.xls,.csv"
          disabled={upload.isPending}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) upload.mutate(f);
            e.target.value = ''; // aynı dosya yeniden seçilebilsin
          }}
        />
      </label>
      {errCode && (
        <p className="form-error" role="alert">
          {t(`newSurvey.importFail.${errCode}`, { defaultValue: t('newSurvey.importFail.other') })}
        </p>
      )}
    </div>
  );
}

/* ---------- Küçük yardımcılar ---------- */

function CatStripe({ cat }: { cat?: Category }) {
  return <span className="pick-row__stripe" style={cat ? { background: cat.color } : undefined} aria-hidden="true" />;
}

function ListSkeleton() {
  return (
    <div className="pick-list">
      <Skeleton height={64} />
      <Skeleton height={64} />
      <Skeleton height={64} />
    </div>
  );
}
