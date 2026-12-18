// Word / Excel / CSV belgesini tarayıcıda, sistemin içinde gösterir (PDF yeni sekmede açılır).
// Yüklenen belgeler ve sistemin ürettiği Excel/CSV dosyaları aynı pencereyi kullanır; "İndir" pencerenin içindedir.
// Word: docx-preview (sayfa düzeni, yazı tipi, tablo, resim); belgedeki bağlantılar yeni sekmede açılır, betik çalışmaz.
// Excel/CSV: kendi okuyucumuz (biçimli sayılar, birleştirilmiş hücreler); satır/sütun sınırı yok, dosyanın tamamı gösterilir.
import { useEffect, useRef, useState } from 'react';
import { Download, X } from 'lucide-react';
import { useTranslation } from '@anket/i18n';
import { readCsv } from './csv';
import { readXlsx, type Cell, type SheetData } from './xlsx';

export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const PDF_MIME = 'application/pdf';

/** Pencerede gösterilebilen türler */
export const canPreview = (mime: string) => mime === DOCX_MIME || mime === XLSX_MIME || mime === 'text/csv';

interface Props {
  name: string;
  mime: string;
  load: () => Promise<ArrayBuffer>;
  onClose: () => void;
  /** Varsa pencerede "İndir" düğmesi çıkar */
  download?: { onClick: () => void; busy?: boolean; failed?: boolean };
}

function Tablo({ sheet }: { sheet: SheetData }) {
  const genislik = Math.max(0, ...sheet.rows.map((r) => r.length), ...(sheet.merges ?? []).map((m) => m.c + m.cs));
  // Birleştirilmiş alanın sol üstü dışındaki hücreler çizilmez
  const ortulu = new Set<string>();
  const birlesik = new Map<string, { rs: number; cs: number }>();
  for (const m of sheet.merges ?? []) {
    birlesik.set(`${m.r}:${m.c}`, { rs: m.rs, cs: m.cs });
    for (let r = m.r; r < m.r + m.rs; r++) for (let c = m.c; c < m.c + m.cs; c++) if (r !== m.r || c !== m.c) ortulu.add(`${r}:${c}`);
  }
  const bos: Cell = { v: '' };
  return (
    <div className="sr-docview__scroll">
      <table className="sr-docview__table">
        {sheet.widths?.length ? (
          <colgroup>
            {Array.from({ length: genislik }, (_, k) => <col key={k} style={sheet.widths?.[k] ? { width: `${Math.round(sheet.widths[k]! * 7 + 10)}px` } : undefined} />)}
          </colgroup>
        ) : null}
        <tbody>
          {sheet.rows.map((r, i) => (
            <tr key={i}>
              {Array.from({ length: genislik }, (_, k) => {
                if (ortulu.has(`${i}:${k}`)) return null;
                const h = r[k] ?? bos;
                const m = birlesik.get(`${i}:${k}`);
                return (
                  <td key={k} rowSpan={m?.rs} colSpan={m?.cs}
                    className={(h.num ? 'is-num' : '') + (h.b ? ' is-bold' : '') || undefined}>{h.v}</td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Word belgesini docx-preview ile çizer (kütüphane yalnız Word açılınca yüklenir) */
function Word({ buf, onError }: { buf: ArrayBuffer; onError: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const kap = ref.current;
    if (!kap) return;
    let iptal = false;
    import('docx-preview')
      .then(({ renderAsync }) => renderAsync(buf, kap, kap, {
        className: 'sr-docx', inWrapper: true, breakPages: true, ignoreLastRenderedPageBreak: true,
        renderHeaders: true, renderFooters: true, renderFootnotes: true, renderEndnotes: true,
        useBase64URL: false, experimental: false,
      }))
      .then(() => {
        if (iptal) return;
        // Belgedeki bağlantılar: yalnız web / e-posta, yeni sekmede ve sayfaya erişimsiz
        kap.querySelectorAll('a[href]').forEach((a) => {
          const href = a.getAttribute('href') ?? '';
          if (href.startsWith('#')) return;
          if (!/^(https?:|mailto:)/i.test(href)) { a.removeAttribute('href'); return; }
          a.setAttribute('target', '_blank');
          a.setAttribute('rel', 'noopener noreferrer');
        });
      })
      .catch(() => { if (!iptal) onError(); });
    return () => { iptal = true; kap.replaceChildren(); };
  }, [buf]);
  return <div ref={ref} className="sr-docview__word" />;
}

type Icerik = { tur: 'docx'; buf: ArrayBuffer } | { tur: 'tablo'; sheets: SheetData[] };

async function ayristir(mime: string, buf: ArrayBuffer): Promise<Icerik> {
  if (mime === DOCX_MIME) return { tur: 'docx', buf };
  if (mime === XLSX_MIME) return { tur: 'tablo', sheets: await readXlsx(buf) };
  const { rows } = readCsv(buf);
  return { tur: 'tablo', sheets: [{ name: '', rows }] };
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

  return (
    <dialog ref={ref} className="sr-viewer sr-docview" aria-label={name}
      onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <div className="sr-viewer__bar">
        <span className="sr-docview__name">{name}</span>
        <span className="sr-docview__actions">
          {download && (
            <button type="button" className="sr-docview__download" disabled={download.busy} onClick={download.onClick}>
              <Download size={18} aria-hidden="true" />{t('doc.download')}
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
          : icerik.tur === 'docx' ? <Word buf={icerik.buf} onError={() => setHata(true)} />
          : (
            <>
              {icerik.sheets.length > 1 && (
                <div className="sr-docview__tabs" role="tablist" aria-label={t('doc.sheets')}>
                  {icerik.sheets.map((s, i) => (
                    <button key={i} type="button" role="tab" aria-selected={i === sayfa} className="sr-docview__tab"
                      onClick={() => setSayfa(i)}>{s.name || i + 1}</button>
                  ))}
                </div>
              )}
              {!secili?.rows.length ? <p className="sr-docview__note">{t('doc.empty')}</p> : <Tablo sheet={secili} />}
            </>
          )}
      </div>
    </dialog>
  );
}
