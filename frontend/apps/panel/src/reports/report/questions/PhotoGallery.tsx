import { reportsApi } from '@anket/api';
import { Modal } from '@anket/ui';
import { downloadBlob, zip } from '../../../lib/xlsx';
import { useEffect, useState } from 'react';

async function readPhoto(url: string) {
  const response = await fetch(url, { redirect: 'error' });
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
  const bitmap = await createImageBitmap(new Blob([data], { type: 'image/webp' }));
  bitmap.close();
  return data;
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
  const base = `/api/reports/${encodeURIComponent(survey)}/questions/${encodeURIComponent(question)}/photos`;
  const query = wave ? '?wave=' + encodeURIComponent(wave) : '';
  const [items, setItems] = useState<string[]>([]);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [imageError, setImageError] = useState(false);
  async function download() {
    setBusy(true);
    setFailed(false);
    try {
      const ids = await reportsApi.photos(survey, question, wave, true);
      let files: { name: string; data: Uint8Array }[] = [];
      let part = 1;
      for (const [index, id] of ids.entries()) {
        if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id)) throw Error();
        files.push({
          name: 'fotograf-' + (index + 1) + '.webp',
          data: await readPhoto(base + '/' + id + '/full' + query),
        });
        if (files.length === 40 || id === ids[ids.length - 1]) {
          downloadBlob(zip(files), 'fotograflar-' + part++ + '.zip');
          files = [];
        }
      }
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    const controller = new AbortController();
    fetch(base + query, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw Error();
        setItems(await response.json());
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [base, query]);
  if (error) return <p role="alert">Fotoğraflar yüklenemedi.</p>;
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
      {canExport && items.length > 0 && (
        <button type="button" disabled={busy} onClick={download}>
          {busy ? 'Hazırlanıyor…' : 'ZIP indir (40’ar fotoğraf)'}
        </button>
      )}
      {failed && <p role="alert">İndirme tamamlanamadı.</p>}
      {items.map((id, i) => (
        <button
          key={id}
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
            alt={String(i + 1) + '. fotoğrafı büyüt'}
          />
        </button>
      ))}
      {selected !== null && items[selected] && (
        <Modal open title={`Fotoğraf ${selected + 1} / ${items.length}`} closeLabel="Kapat"
          width={960} onClose={() => setSelected(null)}>
          {imageError ? <p role="alert">Fotoğraf yüklenemedi.</p> : (
            <img src={base + '/' + items[selected] + '/full' + query}
              alt="Büyütülmüş fotoğraf" onError={() => setImageError(true)}
              style={{ display: 'block', width: '100%', maxHeight: '70vh', objectFit: 'contain' }} />
          )}
        </Modal>
      )}
    </div>
  );
}
