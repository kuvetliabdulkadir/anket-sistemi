import { useTranslation } from '@anket/i18n';
import { reportsApi } from '@anket/api';
import { Button, Modal } from '@anket/ui';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { downloadBlob } from '../../../lib/xlsx';
import { useEffect, useState } from 'react';

async function readPhoto(url: string) {
  const response = await fetch(url, { redirect: 'error', credentials: 'include' });
  if (!response.ok || response.headers.get('content-type')?.split(';')[0] !== 'image/webp') {
    throw new Error('Geçersiz fotoğraf yanıtı');
  }
  const data = new Uint8Array(await response.arrayBuffer());
  const header = new DataView(data.buffer);
  if (data.length < 20 || data.length > 2 * 1024 * 1024 ||
      header.getUint32(0) !== 0x52494646 || header.getUint32(8) !== 0x57454250 ||
      header.getUint32(4, true) + 8 !== data.length) {
    throw new Error('Geçersiz WebP dosyası');
  }
  const blob = new Blob([data], { type: 'image/webp' });
  const bitmap = await createImageBitmap(blob);
  bitmap.close();
  return blob;
}

export function PhotoGallery({
  survey,
  question,
  wave,
  canExport,
}: {
  canExport: boolean;
  survey: string;
  question: string;
  wave: string | null;
}) {
  const { t } = useTranslation('panel');
  const base = `/api/reports/${encodeURIComponent(survey)}/questions/${encodeURIComponent(question)}/photos`;
  const query = wave ? '?wave=' + encodeURIComponent(wave) : '';
  const [items, setItems] = useState<string[]>([]);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [imageError, setImageError] = useState(false);
  async function download(id: string, index: number) {
    setBusy(id);
    setFailed(false);
    try {
      const ids = await reportsApi.photos(survey, question, wave, true, id);
      if (!ids.includes(id) || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id)) {
        throw new Error('Fotoğraf indirilemiyor');
      }
      const photo = await readPhoto(base + '/' + id + '/full' + query);
      downloadBlob(photo, 'fotograf-' + (index + 1) + '.webp');
    } catch {
      setFailed(true);
    } finally {
      setBusy(null);
    }
  }
  useEffect(() => {
    setItems([]);
    setSelected(null);
    setError(false);
    const controller = new AbortController();
    fetch(base + query, { signal: controller.signal, credentials: 'include' })
      .then(async (response) => {
        if (!response.ok) throw Error();
        const data = await response.json();
        if (!controller.signal.aborted) setItems(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [base, query]);
  // Büyük görünümde önceki/sonraki (uçlarda başa/sona sarar); ← → tuşları da aynı işi yapar
  const total = items.length;
  const go = (step: number) => {
    setImageError(false);
    setSelected((i) => (i === null ? i : (i + step + total) % total));
  };
  useEffect(() => {
    if (selected === null || total < 2) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
      if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [selected === null, total]); // yalnız pencere açılıp kapanınca bağlanır
  if (error) return <p role="alert">{t('gallery.loadError')}</p>;
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
      {failed && <p role="alert">{t('gallery.downloadError')}</p>}
      {items.map((id, i) => (
        <div key={id} style={{ display: 'grid', gap: 4 }}>
          <button
            type="button"
            style={{ border: 0, background: 'none', padding: 0, cursor: 'zoom-in' }}
            onClick={() => { setImageError(false); setSelected(i); }}
          >
            <img
              loading="lazy"
              width={144}
              height={108}
              style={{ objectFit: 'cover', borderRadius: 6 }}
              src={base + '/' + id + '/thumb' + query}
              alt={t('gallery.zoom',{index:i+1})}
            />
          </button>
          {canExport && (
            <button
              type="button"
              aria-label={t('gallery.save',{index:i+1})}
              disabled={busy !== null}
              onClick={() => download(id, i)}
            >
              {busy === id ? t('gallery.preparing') : t('gallery.download')}
            </button>
          )}
        </div>
      ))}
      {selected !== null && items[selected] && (
        <Modal open title={t('gallery.title',{index:selected+1,total:items.length})} closeLabel={t('gallery.close')}
          width={960} onClose={() => setSelected(null)}
          footer={total > 1 ? (
            <>
              <Button variant="secondary" onClick={() => go(-1)}><ChevronLeft size={16} aria-hidden="true" />{t('gallery.prev')}</Button>
              <Button variant="secondary" onClick={() => go(1)}>{t('gallery.next')}<ChevronRight size={16} aria-hidden="true" /></Button>
            </>
          ) : undefined}>
          {imageError ? <p role="alert">{t('gallery.error')}</p> : (
            <img src={base + '/' + items[selected] + '/full' + query}
              alt={t('gallery.alt')} onError={() => setImageError(true)}
              style={{ display: 'block', width: '100%', maxHeight: '70vh', objectFit: 'contain' }} />
          )}
        </Modal>
      )}
    </div>
  );
}
