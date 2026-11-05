// "Excel" ve "PDF" düğmeleri bu pencereyi açar (format seçili gelir): biçim, içerik seçimi, gönderim.
// Dosyada da ekrandaki gizlilik kuralları geçerlidir; kişi bazında cevap satırı yoktur (K17), yorumlar maskelidir.
import { useState } from 'react';
import { FileSpreadsheet, FileText } from 'lucide-react';
import type { ExportFormat, ExportPart, ReportSummary } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Modal } from '@anket/ui';
import { RadioCard } from '../../../components/formBits';

const PARTS: ExportPart[] = ['summary', 'questions', 'breakdowns', 'comments'];

type Start = (surveyId: string, format: ExportFormat, parts: ExportPart[], waveId: string | null) => Promise<void>;

/** start: sayfadaki useExport'tan gelir (pencere kapansa da iş takibi sürsün diye) */
export function ExportModal({ r, format, start, onClose }: { r: ReportSummary; format: ExportFormat; start: Start; onClose: () => void }) {
  const { t } = useTranslation('panel');
  const [fmt, setFmt] = useState<ExportFormat>(format);
  const available = PARTS.filter((p) => p !== 'comments' || r.hasComments);
  const [parts, setParts] = useState<ExportPart[]>(available);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const toggle = (p: ExportPart) => setParts(parts.includes(p) ? parts.filter((x) => x !== p) : PARTS.filter((x) => x === p || parts.includes(x)));
  const wave = r.waveId ? r.waves.find((w) => w.id === r.waveId)?.name : t('reports.wave.all', { count: r.waves.length });

  async function create() {
    setBusy(true);
    setFailed(false);
    try {
      await start(r.surveyId, fmt, parts, r.waveId);
      onClose();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open title={t('reports.export.title')} onClose={onClose} closeLabel={t('actions.close', { ns: 'common' })}
      footer={<>
        <Button variant="ghost" onClick={onClose}>{t('actions.cancel', { ns: 'common' })}</Button>
        <Button loading={busy} disabled={!parts.length} onClick={create}>{t('reports.export.create')}</Button>
      </>}>
      <div className="xmodal">
        <div role="radiogroup" aria-label={t('reports.export.format')} className="xmodal__formats">
          <RadioCard checked={fmt === 'xlsx'} onSelect={() => setFmt('xlsx')} icon={<FileSpreadsheet size={18} />} title={t('reports.export.xlsx')} text={t('reports.export.xlsxText')} />
          <RadioCard checked={fmt === 'pdf'} onSelect={() => setFmt('pdf')} icon={<FileText size={18} />} title={t('reports.export.pdf')} text={t('reports.export.pdfText')} />
        </div>
        <fieldset className="xmodal__parts">
          <legend>{t('reports.export.parts')}</legend>
          {available.map((p) => (
            <label key={p} className="check">
              <input type="checkbox" checked={parts.includes(p)} onChange={() => toggle(p)} />
              <span>{t(`reports.export.part.${p}`)}</span>
            </label>
          ))}
        </fieldset>
        <p className="muted small">{t('reports.export.wave', { name: wave })}</p>
        <p className="muted small">{t(r.snapshot ? 'reports.export.snapshotNote' : 'reports.export.privacyNote')}</p>
        {failed && <p className="ed-note is-error" role="alert">{t('reports.export.failed')}</p>}
      </div>
    </Modal>
  );
}
