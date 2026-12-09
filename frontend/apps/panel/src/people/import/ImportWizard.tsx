// Excel ile kişi içe aktarma sihirbazı (tasarım 7.6.2, "/kisiler/ice-aktar", tam sayfa):
// ① Dosya → ② Sütun eşleme → ③ Önizleme ve doğrulama → ④ İşlem → ⑤ Sonuç.
// Dosya tarayıcıda okunur (lib/sheetReader), eşleme burada; doğrulama ve kayıt sunucuda (aynı bütünlük kuralları).
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { importsApi, newIdempotencyKey, type ImportResult, type PeopleImportPreview } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Skeleton } from '@anket/ui';
import { Note } from '../../components/formBits';
import { Stepper } from '../../dispatches/wizard/Stepper';
import { guessHeaderRow, hashOf, MAX_ROWS, readSheetFile, SheetError, type CsvEncoding } from '../../lib/sheetReader';
import { usePersonRoles } from '../../hooks/usePersonRoles';
import { refreshDirectory, useUnitTree } from '../queries';
import { autoMap, buildRows, distinct, fold, missingFields, suggestType, suggestUnit, type MapState } from './mapping';
import { StepCommit, StepResult, type CommitState } from './StepCommit';
import { StepFile, type FileState } from './StepFile';
import { StepMapping } from './StepMapping';
import { StepPreview, type Decisions } from './StepPreview';
import '../../dispatches/wizard/wizard.css';
import '../../surveys/list/list.css';
import '../people.css';
import './import.css';

const STEPS = ['file', 'map', 'preview', 'commit', 'result'];
const EMPTY_MAP: MapState = { columns: [], constType: '', constUnit: '', unitValues: {}, typeValues: {} };

export function ImportWizard() {
  const { t } = useTranslation('panel');
  const qc = useQueryClient();
  const tree = useUnitTree();
  const { roles } = usePersonRoles();
  const [step, setStep] = useState(0);
  const [reached, setReached] = useState(0);
  const [fs, setFs] = useState<FileState | null>(null);
  const [fileErr, setFileErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [m, setM] = useState<MapState>(EMPTY_MAP);
  const [layoutName, setLayoutName] = useState('');
  const [layoutNote, setLayoutNote] = useState<string | null>(null);
  const [preview, setPreview] = useState<PeopleImportPreview | null>(null);
  const [skippedRows, setSkippedRows] = useState(0);
  const [decisions, setDecisions] = useState<Decisions>({});
  const [c, setC] = useState<CommitState>({ mode: 'upsert', deactivate: false, unitId: '', type: '' });
  const [missing, setMissing] = useState<number | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [key] = useState(newIdempotencyKey);

  const rows = fs ? fs.sheets[fs.sheet].rows : [];
  const headers = useMemo(() => (fs ? rows[fs.headerRow] ?? [] : []), [fs, rows]);
  const body = useMemo(() => (fs ? rows.slice(fs.headerRow + 1, fs.headerRow + 1 + MAX_ROWS) : []), [fs, rows]);

  async function onFile(file: File, enc?: CsvEncoding) {
    setBusy(true);
    setFileErr(null);
    try {
      const r = await readSheetFile(file, enc);
      setFs({ file, sheets: r.sheets, sheet: 0, headerRow: guessHeaderRow(r.sheets[0].rows), encoding: r.encoding });
      setReached(0);
    } catch (e) {
      setFs(null);
      setFileErr(t(`people.imp.file.err.${e instanceof SheetError ? e.code : 'unreadable'}`));
    } finally {
      setBusy(false);
    }
  }

  /** ② açılırken: kayıtlı düzen varsa onu, yoksa başlık tanıma ve değer önerilerini uygula */
  async function startMapping() {
    const units = tree.data?.units ?? [];
    const cols = autoMap(headers);
    const layouts = await importsApi.layouts().catch(() => []);
    const hit = layouts.find((l) => l.headers.length === headers.length && l.headers.every((h, i) => fold(h) === fold(headers[i] ?? '')));
    const columns = hit ? headers.map((h) => (hit.columns[h] as MapState['columns'][number]) ?? 'ignore') : cols;
    const u = columns.indexOf('unit');
    const ty = columns.indexOf('type');
    setM({
      columns, constType: '', constUnit: '',
      unitValues: Object.fromEntries((u >= 0 ? distinct(body, u) : []).map((v) => [v, hit?.values.unit?.[v] ?? suggestUnit(v, units)])),
      typeValues: Object.fromEntries((ty >= 0 ? distinct(body, ty) : []).map((v) => [v, (hit?.values.type?.[v] as MapState['typeValues'][string]) ?? suggestType(v, roles)])),
    });
    setLayoutNote(hit ? t('people.imp.map.layoutApplied', { name: hit.name }) : null);
    setLayoutName(hit?.name ?? '');
  }

  async function runPreview() {
    const built = buildRows(body, fs!.headerRow, m);
    if (layoutName.trim()) {
      await importsApi.saveLayout({
        name: layoutName.trim(), headers,
        columns: Object.fromEntries(headers.map((h, i) => [h, m.columns[i]])),
        values: { unit: m.unitValues, type: m.typeValues },
      });
    }
    setSkippedRows(built.skipped);
    setPreview(await importsApi.preview({ fileName: fs!.file.name, hash: await hashOf(fs!.file), rows: built.rows }));
    setDecisions({});
  }

  // "Dosyada olmayanları pasife al" sayısı kapsam değişince yenilenir
  useEffect(() => {
    if (!preview || !c.deactivate) return setMissing(null);
    importsApi.missingCount(preview.id, c.unitId || tree.data?.units.find((x) => !x.parentId)?.id || 'u1', c.type).then((r) => setMissing(r.count));
  }, [preview, c.deactivate, c.unitId, c.type, tree.data]);

  async function next() {
    setErr(null);
    setBusy(true);
    try {
      if (step === 0) await startMapping();
      if (step === 1) await runPreview();
      if (step === 3) {
        const r = await importsApi.commit(preview!.id, {
          mode: c.mode, decisions,
          deactivateMissing: c.deactivate ? { unitId: c.unitId || tree.data?.units.find((x) => !x.parentId)?.id || 'u1', type: c.type } : null,
        }, key);
        setResult(r);
        refreshDirectory(qc);
      }
      setStep(step + 1);
      setReached(Math.max(reached, step + 1));
    } catch {
      setErr(t('people.imp.err'));
    } finally {
      setBusy(false);
    }
  }

  const undecided = preview ? preview.rows.filter((r) => r.status === 'duplicate' && !decisions[r.rowNo]).length : 0;
  const blocked = step === 0 ? !fs : step === 1 ? missingFields(m).length > 0 : step === 2 ? undecided > 0 : false;

  return (
    <>
      <Link to="/kisiler" className="back-link"><ArrowLeft size={16} aria-hidden="true" />{t('menu.people')}</Link>
      <h1 className="page-title">{t('people.imp.title')}</h1>
      <Stepper ariaLabelKey="wizard.stepsLabelPeopleImport" labels={STEPS.map((k) => t(`people.imp.step.${k}`))} current={step} reached={step === 4 ? 4 : Math.min(reached, 3)} onGo={(i) => step < 4 && setStep(i)} />
      {!tree.data ? <Skeleton height={300} /> : (
        <section className="ui-card imp-card">
          {step === 0 && <StepFile state={fs} error={fileErr} busy={busy} onFile={onFile} onChange={(patch) => { setFs({ ...fs!, ...patch }); setReached(0); }} />}
          {step === 1 && <StepMapping headers={headers} body={body} m={m} set={(patch) => { setM({ ...m, ...patch }); setReached(1); }} tree={tree.data} layoutNote={layoutNote} layoutName={layoutName} onLayoutName={setLayoutName} />}
          {step === 2 && preview && <StepPreview p={preview} skippedRows={skippedRows} decisions={decisions} setDecision={(n, d) => setDecisions((x) => { const y = { ...x }; if (d) y[n] = d; else delete y[n]; return y; })} />}
          {step === 3 && preview && <StepCommit p={preview} c={c} set={(patch) => setC({ ...c, ...patch })} tree={tree.data} missing={missing} />}
          {step === 4 && result && <StepResult r={result} />}
          {err && <Note tone="error">{err}</Note>}
          {step < 4 && (
            <div className="imp-foot">
              {step > 0 && <Button variant="ghost" onClick={() => setStep(step - 1)} disabled={busy}>{t('people.imp.back')}</Button>}
              <span className="spacer" />
              {step === 2 && undecided > 0 && <span className="muted small">{t('people.imp.pre.undecided', { count: undecided })}</span>}
              <Button loading={busy} disabled={blocked} onClick={next}>{t(step === 3 ? 'people.imp.start' : 'people.imp.next')}</Button>
            </div>
          )}
        </section>
      )}
    </>
  );
}
