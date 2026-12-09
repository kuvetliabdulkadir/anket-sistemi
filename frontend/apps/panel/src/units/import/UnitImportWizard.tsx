// Excel ile birim ağacı içe aktarma sihirbazı ("/birimler/ice-aktar", tam sayfa):
// ① Dosya → ② Sütun eşleme → ③ Önizleme → ④ İşlem → ⑤ Sonuç.
// Dosya tarayıcıda okunur (lib/sheetReader), eşleme burada; doğrulama ve kayıt sunucuda
// (elle birim eklemeyle aynı kurallar: ad tekilliği, kod tekilliği, en fazla 6 kademe).
//
// Dosya adımı ve metinleri kişi sihirbazıyla paylaşılıyor (StepFile, people.imp.file.*):
// o adımda birime özgü hiçbir şey yok, şablon dışında.
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { newIdempotencyKey, unitImportsApi, type UnitImportPreview, type UnitImportResult, type UnitMissingList } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Skeleton } from '@anket/ui';
import { Note } from '../../components/formBits';
import { Stepper } from '../../dispatches/wizard/Stepper';
import { guessHeaderRow, hashOf, MAX_ROWS, readSheetFile, SheetError, type CsvEncoding } from '../../lib/sheetReader';
import { StepFile, type FileState } from '../../people/import/StepFile';
import { refreshDirectory, useUnitTree } from '../../people/queries';
import { autoMapUnits, buildUnitRows, missingUnitFields, type UnitMapState } from './unitMapping';
import { UnitStepCommit, UnitStepResult } from './UnitStepCommit';
import { UnitStepMapping } from './UnitStepMapping';
import { UnitStepPreview } from './UnitStepPreview';
import '../../dispatches/wizard/wizard.css';
import '../../surveys/list/list.css';
import '../../people/people.css';
import '../../people/import/import.css';

const STEPS = ['file', 'map', 'preview', 'commit', 'result'];
const SABLON = {
  name: 'birim-sablonu',
  rows: [
    ['Birim adı', 'Kod', 'Üst birim', 'Tür', 'Şehir', 'Adres', 'İletişim'],
    ['Döküm', 'DKM', 'Üretim Tesisi', 'Departman', 'İstanbul', '', ''],
  ] as (string | number)[][],
};

export function UnitImportWizard() {
  const { t } = useTranslation('panel');
  const qc = useQueryClient();
  const tree = useUnitTree();
  const [step, setStep] = useState(0);
  const [reached, setReached] = useState(0);
  const [fs, setFs] = useState<FileState | null>(null);
  const [fileErr, setFileErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [m, setM] = useState<UnitMapState>({ columns: [], constType: '' });
  const [preview, setPreview] = useState<UnitImportPreview | null>(null);
  const [skippedRows, setSkippedRows] = useState(0);
  const [deactivate, setDeactivate] = useState(false);
  const [missing, setMissing] = useState<UnitMissingList | null>(null);
  const [result, setResult] = useState<UnitImportResult | null>(null);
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

  async function runPreview() {
    const built = buildUnitRows(body, fs!.headerRow, m);
    setSkippedRows(built.skipped);
    setPreview(await unitImportsApi.preview({ fileName: fs!.file.name, hash: await hashOf(fs!.file), rows: built.rows }));
    setDeactivate(false);
    setMissing(null);
  }

  // "Dosyada olmayanları pasife al" listesi: kutu işaretlenince bir kez okunur.
  useEffect(() => {
    if (!preview || !deactivate) return setMissing(null);
    unitImportsApi.missing(preview.id).then(setMissing).catch(() => setMissing(null));
  }, [preview, deactivate]);

  async function next() {
    setErr(null);
    setBusy(true);
    try {
      if (step === 0) setM({ columns: autoMapUnits(headers), constType: '' });
      if (step === 1) await runPreview();
      if (step === 3) {
        setResult(await unitImportsApi.commit(preview!.id, { deactivateMissing: deactivate }, key));
        refreshDirectory(qc); // ağaç değişti: Birimler ekranı ve birim seçicileri yenilenir
      }
      setStep(step + 1);
      setReached(Math.max(reached, step + 1));
    } catch {
      setErr(t('units.imp.err'));
    } finally {
      setBusy(false);
    }
  }

  // ② adımında ad kolonu eşlenmeden ilerlenemez; tür eksikliği yalnız uyarı.
  const blocked = step === 0 ? !fs : step === 1 ? missingUnitFields(m).includes('name') : false;

  return (
    <>
      <Link to="/birimler" className="back-link"><ArrowLeft size={16} aria-hidden="true" />{t('menu.units')}</Link>
      <h1 className="page-title">{t('units.imp.title')}</h1>
      <Stepper ariaLabelKey="wizard.stepsLabelUnitImport" labels={STEPS.map((k) => t(`people.imp.step.${k}`))} current={step} reached={step === 4 ? 4 : Math.min(reached, 3)} onGo={(i) => step < 4 && setStep(i)} />
      {!tree.data ? <Skeleton height={300} /> : (
        <section className="ui-card imp-card">
          {step === 0 && <StepFile state={fs} error={fileErr} busy={busy} onFile={onFile} templateData={SABLON} onChange={(patch) => { setFs({ ...fs!, ...patch }); setReached(0); }} />}
          {step === 1 && <UnitStepMapping headers={headers} body={body} m={m} tree={tree.data} set={(patch) => { setM({ ...m, ...patch }); setReached(1); }} />}
          {step === 2 && preview && <UnitStepPreview p={preview} skippedRows={skippedRows} />}
          {step === 3 && preview && <UnitStepCommit p={preview} deactivate={deactivate} onDeactivate={setDeactivate} missing={missing} />}
          {step === 4 && result && <UnitStepResult r={result} />}
          {err && <Note tone="error">{err}</Note>}
          {step < 4 && (
            <div className="imp-foot">
              {step > 0 && <Button variant="ghost" onClick={() => setStep(step - 1)} disabled={busy}>{t('people.imp.back')}</Button>}
              <span className="spacer" />
              <Button loading={busy} disabled={blocked} onClick={next}>{t(step === 3 ? 'people.imp.start' : 'people.imp.next')}</Button>
            </div>
          )}
        </section>
      )}
    </>
  );
}
