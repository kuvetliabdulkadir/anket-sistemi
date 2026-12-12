import { reportsApi } from '@anket/api';
import { downloadBlob, zip } from '../../../lib/xlsx';
import { useEffect, useState } from 'react';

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
  async function download() {
    setBusy(true);
    setFailed(false);
    try {
      const ids = await reportsApi.photos(survey, question, wave, true);
      let files: { name: string; data: Uint8Array }[] = [];
      let part = 1;
      for (const id of ids) {
        const response = await fetch(base + '/' + id + '/full' + query);
        if (
          !response.ok ||
          !response.headers.get('content-type')?.startsWith('image/webp')
        )
          throw Error();
        files.push({
          name: id + '.webp',
          data: new Uint8Array(await response.arrayBuffer()),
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
        <a
          key={id}
          href={base + '/' + id + '/full' + query}
          target="_blank"
          rel="noreferrer"
        >
          <img
            loading="lazy"
            width={144}
            height={108}
            style={{ objectFit: 'cover', borderRadius: 6 }}
            src={base + '/' + id + '/thumb' + query}
            alt={String(i + 1) + '. fotoğrafı büyüt'}
          />
        </a>
      ))}
    </div>
  );
}
