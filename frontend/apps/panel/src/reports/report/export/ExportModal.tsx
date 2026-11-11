// "Excel" ve "PDF" düğmeleri bu pencereyi açar (format seçili gelir): biçim, içerik seçimi, gönderim.
// Dosyada da ekrandaki gizlilik kuralları geçerlidir; yorumlar maskelidir. Kişi bazlı cevap sayfası yalnız isimli
// ankette, Excel'de ve yetki varsa seçilebilir; varsayılan olarak KAPALI gelir (bilerek işaretlenir).
import { useState } from 'react';
import { FileSpreadsheet, FileText } from 'lucide-react';
import type { ExportFormat, ExportPart, ReportSummary } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Modal } from '@anket/ui';
import { RadioCard } from '../../../components/formBits';

const PARTS: ExportPart[] = ['summary', 'questions', 'breakdowns', 'comments', 'respondents'];

type Start = (surveyId: string, format: ExportFormat, parts: ExportPart[], waveId: string | null, raw?: boolean) => Promise<void>;

/** start: sayfadaki useExport'tan gelir (pencere kapansa da iş takibi sürsün diye) */
export function ExportModal({ r, format, start, onClose }: { r: ReportSummary; format: ExportFormat; start: Start; onClose: () => void }) {
  const { t } = useTranslation('panel');
  const [fmt, setFmt] = useState<ExportFormat>(format);
  const available = PARTS.filter((p) => (p === 'comments' ? r.hasComments : p === 'respondents' ? r.canRespondents && fmt === 'xlsx' : true));
  const [parts, setParts] = useState<ExportPart[]>(available.filter((p) => p !== 'respondents'));
  // PDF'e geçilince kişi bazlı sayfa seçili kalmasın
  const chosen = parts.filter((p) => available.includes(p));
  const named = chosen.includes('respondents');
  // Maskesiz (ham) metin: yalnız "Ham yorum görme" yetkisiyle ve dosyada metin olacaksa; varsayılan KAPALI
  const canRaw = r.canRawComments && (chosen.includes('comments') || named);
  const [rawOn, setRawOn] = useState(false);
  const raw = canRaw && rawOn;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const toggle = (p: ExportPart) => setParts(parts.includes(p) ? parts.filter((x) => x !== p) : PARTS.filter((x) => x === p || parts.includes(x)));
  const wave = r.waveId ? r.waves.find((w) => w.id === r.waveId)?.name : t('reports.wave.all', { count: r.waves.length });

  async function create() {
    setBusy(true);
    setFailed(false);
    try {
      await start(r.surveyId, fmt, chosen, r.waveId, raw);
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
        <Button loading={busy} disabled={!chosen.length} onClick={create}>{t('reports.export.create')}</Button>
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
              <input type="checkbox" checked={chosen.includes(p)} onChange={() => toggle(p)} />
              <span>{t(`reports.export.part.${p}`)}</span>
            </label>
          ))}
          {canRaw && (
            <label className="check">
              <input type="checkbox" checked={rawOn} onChange={() => setRawOn(!rawOn)} />
              <span>{t('reports.export.raw')}</span>
            </label>
          )}
        </fieldset>
        <p className="muted small">{t('reports.export.wave', { name: wave })}</p>
        {raw && <p className="ed-note is-warn">{t('reports.export.rawNote')}</p>}
        {named ? (
          <p className="ed-note is-warn">{t('reports.export.namedNote')}</p>
        ) : (
          <p className="muted small">{t(r.snapshot ? 'reports.export.snapshotNote' : 'reports.export.privacyNote')}</p>
        )}
        {failed && <p className="ed-note is-error" role="alert">{t('reports.export.failed')}</p>}
      </div>
    </Modal>
  );
}
