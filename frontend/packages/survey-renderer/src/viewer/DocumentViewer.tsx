// Yüklenen Word / Excel / CSV belgesini tarayıcıda, sistemin içinde gösterir (PDF yeni sekmede açılır).
// Doldurma ekranı ve rapor aynı pencereyi kullanır. İçerik metin olarak çizilir; belge içindeki kod çalışmaz.
import { useEffect, useRef, useState } from 'react';
import { Download, X } from 'lucide-react';
import { useTranslation } from '@anket/i18n';
import { readCsv } from './csv';
import { readDocx, type DocBlock } from './docx';
import { readXlsx, type SheetData } from './xlsx';

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const PDF_MIME = 'application/pdf';

/** Pencerede gösterilebilen türler */
export const canPreview = (mime: string) => mime === DOCX || mime === XLSX || mime === 'text/csv';

type Icerik =
  | { tur: 'docx'; blocks: DocBlock[]; truncated: boolean }
  | { tur: 'tablo'; sheets: SheetData[] };

interface Props {
  name: string;
  mime: string;
  load: () => Promise<ArrayBuffer>;
  onClose: () => void;
  /** Varsa pencerede "İndir" düğmesi çıkar (rapor: dışa aktarma izni) */
  download?: { onClick: () => void; busy?: boolean; failed?: boolean };
}

async function ayristir(mime: string, buf: ArrayBuffer): Promise<Icerik> {
  if (mime === DOCX) return { tur: 'docx', ...(await readDocx(buf)) };
  if (mime === XLSX) return { tur: 'tablo', sheets: await readXlsx(buf) };
  const { rows, truncated } = readCsv(buf);
  return { tur: 'tablo', sheets: [{ name: '', rows, truncated }] };
}

function Tablo({ rows }: { rows: string[][] }) {
  const genislik = Math.max(0, ...rows.map((r) => r.length));
  return (
    <div className="sr-docview__scroll">
      <table className="sr-docview__table">
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {Array.from({ length: genislik }, (_, k) => <td key={k}>{r[k] ?? ''}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Word({ blocks }: { blocks: DocBlock[] }) {
  return (
    <div className="sr-docview__page">
      {blocks.map((b, i) => {
        if (b.kind === 'table') return <Tablo key={i} rows={b.rows} />;
        const runs = b.runs.map((r, k) => (
          <span key={k} style={{ fontWeight: r.b ? 700 : undefined, fontStyle: r.i ? 'italic' : undefined, textDecoration: r.u ? 'underline' : undefined }}>
            {r.text}
          </span>
        ));
        if (b.level === 1) return <h2 key={i}>{runs}</h2>;
        if (b.level === 2) return <h3 key={i}>{runs}</h3>;
        if (b.level === 3) return <h4 key={i}>{runs}</h4>;
        return <p key={i} className={b.list ? 'sr-docview__li' : undefined}>{runs.length ? runs : '\u00a0'}</p>;
      })}
    </div>
  );
}

export function DocumentViewer({ name, mime, load, onClose, download }: Props) {
  const { t } = useTranslation('fill');
  const ref = useRef<HTMLDialogElement>(null);
  const [icerik, setIcerik] = useState<Icerik | null>(null);
  const [hata, setHata] = useState(false);
  const [sayfa, setSayfa] = useState(0);

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => { if (d?.open) d.close(); };
  }, []);

  useEffect(() => {
    let iptal = false;
    load()
      .then((buf) => ayristir(mime, buf))
      .then((c) => { if (!iptal) setIcerik(c); })
      .catch(() => { if (!iptal) setHata(true); });
    return () => { iptal = true; };
    // Belge pencere açıkken değişmez; yalnız ilk açılışta yüklenir
  }, []);

  const secili = icerik?.tur === 'tablo' ? icerik.sheets[sayfa] : undefined;
  const kisa = icerik?.tur === 'docx' ? icerik.truncated : !!secili?.truncated;
  const bos = icerik?.tur === 'docx' ? !icerik.blocks.length : secili ? !secili.rows.length : false;

  return (
    <dialog ref={ref} className="sr-viewer sr-docview" aria-label={name}
      onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <div className="sr-viewer__bar">
        <span className="sr-docview__name">{name}</span>
        <span className="sr-docview__actions">
          {download && (
            <button type="button" className="sr-viewer__btn" disabled={download.busy} aria-label={t('doc.download')} title={t('doc.download')}
              onClick={download.onClick}>
              <Download size={20} aria-hidden="true" />
            </button>
          )}
          <button type="button" className="sr-viewer__btn" aria-label={t('photo.close')} title={t('photo.close')} onClick={onClose}>
            <X size={20} aria-hidden="true" />
          </button>
        </span>
      </div>
      <div className="sr-docview__body">
        {download?.failed && <p role="alert" className="sr-docview__note">{t('doc.downloadError')}</p>}
        {hata ? <p role="alert" className="sr-docview__note">{t('doc.error')}</p>
          : !icerik ? <p role="status" className="sr-docview__note">{t('doc.loading')}</p>
          : (
            <>
              {icerik.tur === 'tablo' && icerik.sheets.length > 1 && (
                <div className="sr-docview__tabs" role="tablist" aria-label={t('doc.sheets')}>
                  {icerik.sheets.map((s, i) => (
                    <button key={i} type="button" role="tab" aria-selected={i === sayfa} className="sr-docview__tab"
                      onClick={() => setSayfa(i)}>{s.name || i + 1}</button>
                  ))}
                </div>
              )}
              <p className="sr-docview__note">{t('doc.preview')}{kisa ? ' ' + t('doc.truncated') : ''}</p>
              {bos ? <p className="sr-docview__note">{t('doc.empty')}</p>
                : icerik.tur === 'docx' ? <Word blocks={icerik.blocks} />
                : secili && <Tablo rows={secili.rows} />}
            </>
          )}
      </div>
    </dialog>
  );
}
