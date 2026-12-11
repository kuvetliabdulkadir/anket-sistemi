// Excel ile pasife al (tasarım 7.6.2 sonu, "/kisiler/pasife-al"): dosya (sicil/cari kod, telefon ya da ad+soyad kolonu) →
// eşleşme önizlemesi: Pasife alınacak · Zaten pasif (tekrar işlenmez) · Bulunamadı · Kilitli kaynak (kaynağında kapatılmalı) ·
// Dosyada tekrar · Birden fazla eşleşme (ada göre eşleştirmede; PASİFE ALINMAZ) → onay → sonuç.
// Aynı işlem iki kez gönderilirse tekillik anahtarı ikinciyi yok sayar.
import { Select } from '../../components/Select';
import { useState } from 'react';
import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { importsApi, newIdempotencyKey, type DeactivateKey, type DeactivatePreview } from '@anket/api';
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
  const f = (k: string, o?: Record<string, unknown>) => t(`people.deact.${k}`, o ?? {});
  const qc = useQueryClient();
  const [step, setStep] = useState(0);
  const [fs, setFs] = useState<FileState | null>(null);
  const [fileErr, setFileErr] = useState<string | null>(null);
  const [col, setCol] = useState(0);
  /** Ada göre eşleştirmede soyad kolonu; -1 = ad ve soyad tek kolonda. */
  const [col2, setCol2] = useState(-1);
  /** Birim kolonu (isteğe bağlı): aynı adlı iki kişiyi ayırmak için daraltıcı. */
  const [colUnit, setColUnit] = useState(-1);
  const [keyType, setKeyType] = useState<DeactivateKey>('externalRef');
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
      // Başlıktan tahmin: telefon → sicil/cari → ad soyad. Hiçbiri yoksa ilk kolon.
      const h = (r.sheets[0].rows[hr] ?? []).map(fold);
      const phoneCol = h.findIndex((x) => /tel|gsm|cep/.test(x));
      const refCol = h.findIndex((x) => /sicil|cari|kod/.test(x));
      const fullCol = h.findIndex((x) => /^(ad soyad|adi soyadi|ad soyadi|isim soyisim|personel adi|calisan)$/.test(x));
      const adCol = h.findIndex((x) => /^(ad|adi|isim)$/.test(x));
      const soyadCol = h.findIndex((x) => /^(soyad|soyadi|soyisim)$/.test(x));
      const birimCol = h.findIndex((x) => /birim|departman|bolum|sube|magaza/.test(x));

      setCol2(-1);
      setColUnit(-1);
      if (phoneCol >= 0) {
        setKeyType('phone');
        setCol(phoneCol);
      } else if (refCol >= 0) {
        setKeyType('externalRef');
        setCol(refCol);
      } else if (fullCol >= 0 || adCol >= 0) {
        setKeyType('name');
        setCol(fullCol >= 0 ? fullCol : adCol);
        if (fullCol < 0 && soyadCol >= 0) setCol2(soyadCol);
        setColUnit(birimCol);
      } else {
        setKeyType('externalRef');
        setCol(0);
      }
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
        const deger = (r: string[]) => {
          const ilk = (r[col] ?? '').trim();
          // Soyad ayrı kolondaysa birleştirilir; tek kolonsa olduğu gibi gider.
          return keyType === 'name' && col2 >= 0 ? `${ilk} ${(r[col2] ?? '').trim()}`.trim() : ilk;
        };
        const values = rows.slice(fs!.headerRow + 1)
          .map((r, i) => ({
            rowNo: fs!.headerRow + 2 + i,
            value: deger(r),
            unit: keyType === 'name' && colUnit >= 0 ? (r[colUnit] ?? '').trim() : undefined,
            skip: isSkippable(r),
          }))
          .filter((x) => !x.skip && x.value)
          .map(({ rowNo, value, unit }) => ({ rowNo, value, unit }));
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
      <Stepper ariaLabelKey="wizard.stepsLabelPeopleImport" labels={STEPS.map((k) => f(`step.${k}`))} current={step} reached={step} onGo={(i) => step < 3 && setStep(i)} />
      <section className="ui-card imp-card">
        {step === 0 && <StepFile state={fs} error={fileErr} busy={busy} onFile={onFile} onChange={(x) => setFs({ ...fs!, ...x })} template={false} />}
        {step === 1 && (
          <div className="imp-step">
            <p className="muted">{f('columnText')}</p>
            <div className="wz-row">
              <label className="imp-inline">
                <span>{f('keyType')}</span>
                <Select className="ui-input" value={keyType} onChange={(e) => setKeyType(e.target.value as DeactivateKey)}>
                  <option value="externalRef">{f('byRef')}</option>
                  <option value="phone">{f('byPhone')}</option>
                  <option value="name">{f('byName')}</option>
                </Select>
              </label>
              <label className="imp-inline">
                <span>{keyType === 'name' ? f('colName') : f('column')}</span>
                <Select className="ui-input" value={col} onChange={(e) => setCol(Number(e.target.value))}>
                  {headers.map((h, i) => <option key={i} value={i}>{h || t('people.imp.map.noHeader', { n: i + 1 })}</option>)}
                </Select>
              </label>
              {keyType === 'name' && (
                <>
                  <label className="imp-inline">
                    <span>{f('colSurname')}</span>
                    <Select className="ui-input" value={col2} onChange={(e) => setCol2(Number(e.target.value))}>
                      <option value={-1}>{f('sameColumn')}</option>
                      {headers.map((h, i) => <option key={i} value={i}>{h || t('people.imp.map.noHeader', { n: i + 1 })}</option>)}
                    </Select>
                  </label>
                  <label className="imp-inline">
                    <span>{f('colUnit')}</span>
                    <Select className="ui-input" value={colUnit} onChange={(e) => setColUnit(Number(e.target.value))}>
                      <option value={-1}>{f('noColumn')}</option>
                      {headers.map((h, i) => <option key={i} value={i}>{h || t('people.imp.map.noHeader', { n: i + 1 })}</option>)}
                    </Select>
                  </label>
                </>
              )}
            </div>
            {keyType === 'name' && <Note tone="warn">{f('nameWarn')}</Note>}
            <p className="muted small">{f('sample', {
              list: rows.slice(fs!.headerRow + 1, fs!.headerRow + 4)
                .map((r) => (keyType === 'name' && col2 >= 0 ? `${r[col] ?? ''} ${r[col2] ?? ''}`.trim() : r[col]))
                .filter(Boolean).join(' · ') || '—',
            })}</p>
          </div>
        )}
        {step === 2 && p && (
          <div className="imp-step">
            {list(f('will'), p.toDeactivate.map((x) => `${x.rowNo}. ${x.name} — ${x.unit}`), 'is-warn')}
            <p className="muted"><strong className="table__num">{p.alreadyInactive}</strong> {f('already')}</p>
            {list(f('notFound'), p.notFound.map((x) => `${x.rowNo}. ${x.value}`))}
            {list(f('locked'), p.lockedSource.map((x) => `${x.rowNo}. ${x.name}`), 'is-err')}
            {list(f('dupInFile'), p.duplicateInFile.map((x) => `${x.rowNo}. ${x.value}`))}
            {list(
              f('ambiguous'),
              p.ambiguous.map((x) => `${x.rowNo}. ${x.value} → ${x.matches.map((m) => `${m.name} (${m.unit})`).join(', ')}`),
              'is-err',
            )}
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
