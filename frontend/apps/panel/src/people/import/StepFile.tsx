// İçe aktarma ① Dosya: sürükle-bırak, "Örnek şablonu indir" (zorunlu değil), sayfa seçici, başlık satırı (otomatik bulunur,
// yanlışsa önizlemede doğru satıra tıklanır), CSV'de "Karakterler bozuk mu? Kodlamayı değiştir".
import { Select } from '../../components/Select';
import { useRef, useState, type DragEvent } from 'react';
import { FileSpreadsheet, UploadCloud } from 'lucide-react';
import { useTranslation } from '@anket/i18n';
import { Button } from '@anket/ui';
import { Note } from '../../components/formBits';
import { downloadXlsx } from '../../lib/xlsx';
import type { CsvEncoding, SheetData } from '../../lib/sheetReader';

export interface FileState {
  file: File;
  sheets: SheetData[];
  sheet: number;
  headerRow: number;
  encoding: CsvEncoding | null;
}

interface Props {
  state: FileState | null;
  error: string | null;
  busy: boolean;
  onFile: (f: File, enc?: CsvEncoding) => void;
  onChange: (patch: Partial<FileState>) => void;
  template?: boolean;
  /** Örnek şablon: verilmezse kişi şablonu indirilir (birim aktarmada kendi şablonu gelir). */
  templateData?: { name: string; rows: (string | number)[][] };
}

const KISI_SABLONU = {
  name: 'kisi-sablonu',
  rows: [
    ['Ad', 'Soyad', 'Telefon', 'Sicil / Cari kod', 'Birim', 'Tür', 'E-posta', 'Grup'],
    ['Ayşe', 'Yılmaz', '0532 000 00 00', 'S-1001', 'Döküm', 'Çalışan', '', 'Vardiya A'],
  ] as (string | number)[][],
};

export function StepFile({ state, error, busy, onFile, onChange, template = true, templateData = KISI_SABLONU }: Props) {
  const { t } = useTranslation('panel');
  const f = (k: string, o?: Record<string, unknown>) => t(`people.imp.file.${k}`, o ?? {});
  // CSV kodlama kutusu kapalı başlar: doğru sezildiği sürece kullanıcıya soru sorulmaz
  const [encOpen, setEncOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const rows = state ? state.sheets[state.sheet].rows : [];
  const width = Math.min(8, Math.max(0, ...rows.slice(0, 10).map((r) => r.length)));

  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const file = e.dataTransfer.files[0];
    if (file) onFile(file);
  };

  return (
    <div className="imp-step">
      <div className={'dropzone' + (over ? ' is-over' : '')} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}>
        <UploadCloud size={28} aria-hidden="true" />
        <strong>{state ? state.file.name : f('drop')}</strong>
        <span className="muted small">{f('limits')}</span>
        <Button variant="secondary" loading={busy} onClick={() => input.current?.click()}>{state ? f('change') : f('pick')}</Button>
        <input ref={input} type="file" hidden accept=".xlsx,.csv,.txt,.xls" onChange={(e) => { const file = e.target.files?.[0]; if (file) onFile(file); e.target.value = ''; }} />
      </div>
      {template && (
        <p className="muted small">
          {f('templateText')}{' '}
          <button type="button" className="link-btn" onClick={() => downloadXlsx(templateData.name, templateData.rows)}>{f('template')}</button>
        </p>
      )}
      {error && <Note tone="error">{error}</Note>}

      {state && (
        <>
          <div className="wz-row">
            {state.sheets.length > 1 && (
              <label className="imp-inline">
                <span>{f('sheet')}</span>
                <Select className="ui-input" value={state.sheet} onChange={(e) => onChange({ sheet: Number(e.target.value), headerRow: 0 })}>
                  {state.sheets.map((s, i) => <option key={i} value={i}>{s.name}</option>)}
                </Select>
              </label>
            )}
            {/* Kodlama kendiliğinden sezilir (sheetReader.decodeCsv); kutu yalnız yanlış sezdiğinde açılır */}
            {state.encoding && encOpen && (
              <label className="imp-inline">
                <span>{f('encoding')}</span>
                <Select className="ui-input" value={state.encoding} onChange={(e) => onFile(state.file, e.target.value as CsvEncoding)}>
                  <option value="utf-8">UTF-8</option>
                  <option value="windows-1254">{f('turkish')}</option>
                </Select>
              </label>
            )}
          </div>
          {state.encoding && (encOpen
            ? <p className="muted small">{f('encodingHint')}</p>
            : <Button variant="ghost" size="sm" onClick={() => setEncOpen(true)}>{f('encodingToggle')}</Button>)}
          <p className="imp-label"><FileSpreadsheet size={16} aria-hidden="true" />{f('headerPick')}</p>
          <div className="table-wrap imp-raw">
            <table className="table">
              <tbody>
                {rows.slice(0, 10).map((r, i) => (
                  <tr key={i} className={i === state.headerRow ? 'is-selected' : i < state.headerRow ? 'is-above' : undefined}>
                    <td className="table__check">
                      <input type="radio" name="hdr" aria-label={f('headerRow', { n: i + 1 })} checked={i === state.headerRow} onChange={() => onChange({ headerRow: i })} />
                    </td>
                    <td className="muted table__num">{i + 1}</td>
                    {Array.from({ length: width }, (_, c) => <td key={c}>{r[c] ?? ''}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">{f('rowCount', { count: Math.max(0, rows.length - state.headerRow - 1) })}</p>
        </>
      )}
    </div>
  );
}
