// Excel ile pasife al (tasarım 7.6.2 sonu, "/kisiler/pasife-al"): dosya (tek kolon: sicil/cari kod veya telefon) →
// eşleşme önizlemesi: Pasife alınacak · Zaten pasif (tekrar işlenmez) · Bulunamadı · Kilitli kaynak (kaynağında kapatılmalı) ·
// Dosyada tekrar → onay → sonuç. Aynı işlem iki kez gönderilirse tekillik anahtarı ikinciyi yok sayar.
import { useState } from 'react';
import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { importsApi, newIdempotencyKey, type DeactivatePreview } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button } from '@anket/ui';
import { Note } from '../../components/formBits';
import { Stepper } from '../../dispatches/wizard/Stepper';
import { guessHeaderRow, readSheetFile, SheetError, type CsvEncoding } from '../../lib/sheetReader';
import { refreshDirectory } from '../queries';
import { fold, isSkippable } from './mapping';
import { StepFile, type FileState } from './StepFile';
import '../../dispatches/wizard/wizard.css';
import '../../surveys/list/list.css';
import '../people.css';
import './import.css';

const STEPS = ['file', 'column', 'preview', 'result'];

export function DeactivateWizard() {
  const { t } = useTranslation('panel');
  const f = (k: string, o?: Record<string, unknown>) => t(`people.deact.${k}`, o);
  const qc = useQueryClient();
  const [step, setStep] = useState(0);
  const [fs, setFs] = useState<FileState | null>(null);
  const [fileErr, setFileErr] = useState<string | null>(null);
  const [col, setCol] = useState(0);
  const [keyType, setKeyType] = useState<'externalRef' | 'phone'>('externalRef');
  const [p, setP] = useState<DeactivatePreview | null>(null);
  const [done, setDone] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [key] = useState(newIdempotencyKey);
  const rows = fs ? fs.sheets[fs.sheet].rows : [];
  const headers = fs ? rows[fs.headerRow] ?? [] : [];

  async function onFile(file: File, enc?: CsvEncoding) {
    setBusy(true);
    setFileErr(null);
    try {
      const r = await readSheetFile(file, enc);
      const hr = guessHeaderRow(r.sheets[0].rows);
      setFs({ file, sheets: r.sheets, sheet: 0, headerRow: hr, encoding: r.encoding });
      // Başlıktan tahmin: telefon kolonu varsa telefon, yoksa sicil/cari
      const h = (r.sheets[0].rows[hr] ?? []).map(fold);
      const phoneCol = h.findIndex((x) => /tel|gsm|cep/.test(x));
      setCol(Math.max(0, phoneCol >= 0 ? phoneCol : h.findIndex((x) => /sicil|cari|kod/.test(x))));
      setKeyType(phoneCol >= 0 ? 'phone' : 'externalRef');
    } catch (e) {
      setFs(null);
      setFileErr(t(`people.imp.file.err.${e instanceof SheetError ? e.code : 'unreadable'}`));
    } finally {
      setBusy(false);
    }
  }

  async function next() {
    setBusy(true);
    setErr(null);
    try {
      if (step === 1) {
        const values = rows.slice(fs!.headerRow + 1).map((r, i) => ({ rowNo: fs!.headerRow + 2 + i, value: (r[col] ?? '').trim(), skip: isSkippable(r) }))
          .filter((x) => !x.skip && x.value).map(({ rowNo, value }) => ({ rowNo, value }));
        setP(await importsApi.deactivatePreview({ fileName: fs!.file.name, key: keyType, values }));
      }
      if (step === 2) {
        setDone((await importsApi.deactivateCommit(p!.id, key)).deactivated);
        refreshDirectory(qc);
      }
      setStep(step + 1);
    } catch {
      setErr(t('people.imp.err'));
    } finally {
      setBusy(false);
    }
  }

  const list = (title: string, items: string[], tone = '') => (
    <details className={`imp-group ${tone}`} open={items.length > 0 && items.length <= 10}>
      <summary><strong className="table__num">{items.length}</strong> {title}</summary>
      {items.length > 0 && <ul className="imp-msgs">{items.slice(0, 100).map((x, i) => <li key={i}>{x}</li>)}</ul>}
    </details>
  );

  return (
    <>
      <Link to="/kisiler" className="back-link"><ArrowLeft size={16} aria-hidden="true" />{t('menu.people')}</Link>
      <h1 className="page-title">{f('title')}</h1>
      <Stepper labels={STEPS.map((k) => f(`step.${k}`))} current={step} reached={step} onGo={(i) => step < 3 && setStep(i)} />
      <section className="ui-card imp-card">
        {step === 0 && <StepFile state={fs} error={fileErr} busy={busy} onFile={onFile} onChange={(x) => setFs({ ...fs!, ...x })} template={false} />}
        {step === 1 && (
          <div className="imp-step">
            <p className="muted">{f('columnText')}</p>
            <div className="wz-row">
              <label className="imp-inline">
                <span>{f('column')}</span>
                <select className="ui-input" value={col} onChange={(e) => setCol(Number(e.target.value))}>
                  {headers.map((h, i) => <option key={i} value={i}>{h || t('people.imp.map.noHeader', { n: i + 1 })}</option>)}
                </select>
              </label>
              <label className="imp-inline">
                <span>{f('keyType')}</span>
                <select className="ui-input" value={keyType} onChange={(e) => setKeyType(e.target.value as 'externalRef' | 'phone')}>
                  <option value="externalRef">{f('byRef')}</option>
                  <option value="phone">{f('byPhone')}</option>
                </select>
              </label>
            </div>
            <p className="muted small">{f('sample', { list: rows.slice(fs!.headerRow + 1, fs!.headerRow + 4).map((r) => r[col]).filter(Boolean).join(' · ') || '—' })}</p>
          </div>
        )}
        {step === 2 && p && (
          <div className="imp-step">
            {list(f('will'), p.toDeactivate.map((x) => `${x.rowNo}. ${x.name} — ${x.unit}`), 'is-warn')}
            <p className="muted"><strong className="table__num">{p.alreadyInactive}</strong> {f('already')}</p>
            {list(f('notFound'), p.notFound.map((x) => `${x.rowNo}. ${x.value}`))}
            {list(f('locked'), p.lockedSource.map((x) => `${x.rowNo}. ${x.name}`), 'is-err')}
            {list(f('dupInFile'), p.duplicateInFile.map((x) => `${x.rowNo}. ${x.value}`))}
            {p.toDeactivate.length > 0 && <Note tone="warn">{f('confirm', { count: p.toDeactivate.length })}</Note>}
          </div>
        )}
        {step === 3 && done !== null && (
          <div className="imp-step imp-result">
            <p className="imp-result__big">{f('result', { count: done })}</p>
            <Link to="/kisiler" className="ui-btn ui-btn--primary ui-btn--md">{t('people.imp.result.back')}</Link>
          </div>
        )}
        {err && <Note tone="error">{err}</Note>}
        {step < 3 && (
          <div className="imp-foot">
            {step > 0 && <Button variant="ghost" onClick={() => setStep(step - 1)} disabled={busy}>{t('people.imp.back')}</Button>}
            <span className="spacer" />
            <Button variant={step === 2 ? 'danger' : 'primary'} loading={busy} disabled={!fs || (step === 2 && !p?.toDeactivate.length)} onClick={next}>
              {step === 2 ? f('start', { count: p?.toDeactivate.length ?? 0 }) : t('people.imp.next')}
            </Button>
          </div>
        )}
      </section>
    </>
  );
}
