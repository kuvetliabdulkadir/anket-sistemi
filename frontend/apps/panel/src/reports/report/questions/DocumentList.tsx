// Fotoğraf sorusundaki belgeler (PDF, Word, Excel, CSV): ad + boyut.
// PDF "Aç" ile yeni sekmede tarayıcının PDF görüntüleyicisinde açılır (oradan indirilebilir);
// "İndir" dışa aktarma izni ister ve denetime yazılır. Word/Excel/CSV yalnız indirilir.
import { useEffect, useState } from 'react';
import { Download, ExternalLink, FileText } from 'lucide-react';
import { reportDocumentUrl, reportsApi, type ReportDocument } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { downloadBlob } from '../../../lib/xlsx';

const boyut = (n: number) =>
  n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} MB`;

export function DocumentList({ survey, question, wave, canExport }: { survey: string; question: string; wave: string | null; canExport: boolean }) {
  const { t } = useTranslation('panel');
  const [items, setItems] = useState<ReportDocument[] | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let iptal = false;
    setItems(null);
    setError(false);
    reportsApi.documents(survey, question, wave)
      .then((d) => { if (!iptal) setItems(d); })
      .catch(() => { if (!iptal) setError(true); });
    return () => { iptal = true; };
  }, [survey, question, wave]);

  async function indir(d: ReportDocument) {
    setBusy(d.id);
    setFailed(false);
    try {
      const res = await fetch(reportDocumentUrl(survey, question, d.id, 'download', wave), { method: 'POST', credentials: 'include', redirect: 'error' });
      if (!res.ok) throw new Error();
      downloadBlob(await res.blob(), d.name);
    } catch {
      setFailed(true);
    } finally {
      setBusy(null);
    }
  }

  if (error) return <p role="alert">{t('gallery.docsLoadError')}</p>;
  if (!items?.length) return null;
  return (
    <div className="qdocs">
      <h4 className="qdocs__title">{t('gallery.docs')}</h4>
      {failed && <p role="alert">{t('gallery.docDownloadError')}</p>}
      <ul className="qdocs__list">
        {items.map((d) => (
          <li key={d.id} className="qdocs__item">
            <FileText size={16} aria-hidden="true" />
            <span className="qdocs__name">{d.name}</span>
            <span className="muted small table__num">{boyut(d.size)}</span>
            {d.mime === 'application/pdf' && (
              <a className="ui-btn ui-btn--secondary ui-btn--sm" href={reportDocumentUrl(survey, question, d.id, 'view', wave)}
                target="_blank" rel="noopener noreferrer" aria-label={t('gallery.docOpenLabel', { name: d.name })}>
                <ExternalLink size={14} aria-hidden="true" />{t('gallery.docOpen')}
              </a>
            )}
            {canExport && (
              <button type="button" className="ui-btn ui-btn--secondary ui-btn--sm" disabled={busy !== null}
                aria-label={t('gallery.docDownloadLabel', { name: d.name })} onClick={() => void indir(d)}>
                <Download size={14} aria-hidden="true" />{busy === d.id ? t('gallery.preparing') : t('gallery.download')}
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
