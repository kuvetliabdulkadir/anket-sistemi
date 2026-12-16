import { createContext, useContext, useState } from 'react';
import { useTranslation } from '@anket/i18n';
import { discardPhoto, pendingPhotoUrl, uploadPhoto } from '@anket/api';
import type { QuestionInputProps } from '../types';

export const PhotoToken = createContext<{
  token: string | null;
  pending: (change: number) => void;
}>({ token: null, pending: () => {} });

async function compress(file: File) {
  if (
    !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
    file.size > 25 * 1024 * 1024
  )
    throw Error();
  const image = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  try {
    if (image.width * image.height > 40000000) throw Error();
    const scale = Math.min(1, 1920 / Math.max(image.width, image.height));
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw Error();
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
  } finally {
    image.close();
  }
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/webp', 0.8),
  );
  if (!blob || blob.size > 2097152) throw Error();
  return blob;
}

export function Photo({
  question,
  value,
  onChange,
  privacy,
}: QuestionInputProps) {
  const { t } = useTranslation('fill');
  const { token, pending } = useContext(PhotoToken);
  const ids = Array.isArray(value) ? value : [];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [previews, setPreviews] = useState<Record<string, string>>({});
  async function remove(id: string) {
    pending(1);
    setBusy(true);
    setError('');
    try {
      if (token) await discardPhoto(token, question.id, id);
      setPreviews(({ [id]: removed, ...rest }) => rest);
      onChange(ids.filter((x) => x !== id));
    } catch {
      setError(t('photo.removeError'));
    } finally {
      pending(-1);
      setBusy(false);
    }
  }
  async function add(file?: File) {
    if (!file || busy) return;
    pending(1);
    setBusy(true);
    setError('');
    try {
      const blob = await compress(file);
      const { id } = token
        ? await uploadPhoto(token, question.id, blob)
        : { id: crypto.randomUUID() };
      const reader = new FileReader();
      reader.onload = () =>
        setPreviews((old) => ({ ...old, [id]: String(reader.result) }));
      reader.readAsDataURL(blob);
      onChange([...ids, id]);
    } catch (cause) {
      setError(cause instanceof Error && 'status' in cause && cause.status === 507
        ? t('photo.quota')
        : t('photo.failed'));
    } finally {
      pending(-1);
      setBusy(false);
    }
  }
  return (
    <fieldset disabled={busy} style={{ border: 0, padding: 0, minWidth: 0 }}>
      <legend>
        {t('photo.info',{max:question.maxItems ?? 3})}
      </legend>
      {privacy !== 'named' && (
        <p>
          {t('photo.privacy')}
        </p>
      )}
      {ids.map((id, index) => (
        <div key={id}>
          {(previews[id] || token) && <img referrerPolicy="no-referrer" src={previews[id] ?? '/api' + pendingPhotoUrl(token!, question.id, id)} width={112} alt="" />}
          <button
            type="button"
            onClick={() => void remove(id)}
          >
            {t('photo.remove',{index:index+1})}
          </button>
        </div>
      ))}
      {ids.length < (question.maxItems ?? 3) && (
        <input
          aria-label={t('photo.add')}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          style={{ maxWidth: '100%' }}
          onChange={(e) => {
            void add(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      )}
      {ids.length < (question.maxItems ?? 3) && (
        <label style={{ display: 'block' }}>
          {t('photo.camera')}
          <input
            type="file"
            capture="environment"
            accept="image/jpeg,image/png,image/webp"
            style={{ maxWidth: '100%' }}
            onChange={(e) => {
              void add(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
      )}
      {busy && <p role="status">{t('photo.busy')}</p>}
      {error && (
        <p role="alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}
