import { createContext, useContext, useState } from 'react';
import { useTranslation } from '@anket/i18n';
import { Camera, ImagePlus, ShieldAlert, X } from 'lucide-react';
import { discardPhoto, pendingPhotoUrl, uploadPhoto } from '@anket/api';
import type { QuestionInputProps } from '../types';

export const PhotoToken = createContext<{
  token: string | null;
  pending: (change: number) => void;
}>({ token: null, pending: () => {} });

// Apple fotoğrafı (HEIC/HEIF): türü boş gelebilir, uzantıdan da tanınır
const isHeic = (file: File) =>
  ['image/heic', 'image/heif'].includes(file.type) ||
  (!file.type && /\.(heic|heif)$/i.test(file.name));
const PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif';
class HeicError extends Error {}

// Önce createImageBitmap; olmazsa <img> ile çöz (bazı Safari sürümleri HEIC'i yalnız böyle açar)
async function decode(file: File): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  try {
    const bitmap = await createImageBitmap(file);
    return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
  } catch {
    const url = URL.createObjectURL(file);
    const img = new Image();
    try {
      img.src = url;
      await img.decode();
    } catch {
      URL.revokeObjectURL(url);
      throw isHeic(file) ? new HeicError() : Error();
    }
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
  }
}

// Tarayıcıda küçültüp WebP'ye çevirir; sunucu yine yalnız JPEG/PNG/WebP kabul eder
async function compress(file: File) {
  if (
    !(['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || isHeic(file)) ||
    file.size > 25 * 1024 * 1024
  )
    throw Error();
  const image = await decode(file);
  const canvas = document.createElement('canvas');
  try {
    if (image.width * image.height > 40000000) throw Error();
    const scale = Math.min(1, 1920 / Math.max(image.width, image.height));
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw Error();
    context.drawImage(image.source, 0, 0, canvas.width, canvas.height);
  } finally {
    image.close();
  }
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/webp', 0.8),
  );
  if (!blob || blob.size > 2097152) throw Error();
  return blob;
}

// Aynı dosyayı tanımak için içerik özeti (güvenli bağlam yoksa ad+boyut+tarih)
async function fingerprint(file: File) {
  if (file.size > 25 * 1024 * 1024) throw Error(); // büyük dosyayı belleğe okumadan reddet
  if (!crypto.subtle) return `${file.name}|${file.size}|${file.lastModified}`;
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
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
  const [hashes, setHashes] = useState<Record<string, string>>({});
  async function remove(id: string) {
    pending(1);
    setBusy(true);
    setError('');
    try {
      if (token) await discardPhoto(token, question.id, id);
      setPreviews(({ [id]: removed, ...rest }) => rest);
      setHashes(({ [id]: removed, ...rest }) => rest);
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
      // Aynı soruya aynı fotoğraf ikinci kez yüklenmez
      const hash = await fingerprint(file);
      if (Object.entries(hashes).some(([k, h]) => h === hash && ids.includes(k))) {
        setError(t('photo.duplicate'));
        return;
      }
      const blob = await compress(file);
      const { id } = token
        ? await uploadPhoto(token, question.id, blob)
        : { id: crypto.randomUUID() };
      // Sunucu aynı fotoğrafı tanıdı: cevapta zaten varsa uyar, yoksa (yenilemede düşmüşse) yeniden bağla
      if (ids.includes(id)) {
        setError(t('photo.duplicate'));
        return;
      }
      const reader = new FileReader();
      reader.onload = () =>
        setPreviews((old) => ({ ...old, [id]: String(reader.result) }));
      reader.readAsDataURL(blob);
      setHashes((old) => ({ ...old, [id]: hash }));
      onChange([...ids, id]);
    } catch (cause) {
      setError(cause instanceof HeicError
        ? t('photo.heic')
        : cause instanceof Error && 'status' in cause && cause.status === 507
          ? t('photo.quota')
          : t('photo.failed'));
    } finally {
      pending(-1);
      setBusy(false);
    }
  }
  const max = question.maxItems ?? 3;
  // Gizli dosya girişi; görünen kısım etiketin kendisi (düğme gibi)
  const picker = (camera: boolean) => (
    <label className="sr-option sr-option--center sr-photo__pick">
      {camera ? <Camera size={18} aria-hidden="true" /> : <ImagePlus size={18} aria-hidden="true" />}
      {t(camera ? 'photo.camera' : 'photo.add')}
      <input
        className="sr-photo__file"
        type="file"
        accept={PHOTO_ACCEPT}
        capture={camera ? 'environment' : undefined}
        onChange={(e) => {
          void add(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
    </label>
  );
  return (
    <fieldset className="sr-photo" disabled={busy}>
      <p className="sr-hint">{t('photo.info', { max })}</p>
      {privacy !== 'named' && (
        <p className="sr-photo__note">
          <ShieldAlert size={16} aria-hidden="true" />
          <span>{t('photo.privacy')}</span>
        </p>
      )}
      {ids.length > 0 && (
        <ul className="sr-photo__grid">
          {ids.map((id, index) => (
            <li key={id} className="sr-photo__item">
              {(previews[id] || token) && (
                <img referrerPolicy="no-referrer" src={previews[id] ?? '/api' + pendingPhotoUrl(token!, question.id, id)} alt="" />
              )}
              <button
                type="button"
                className="sr-photo__remove"
                aria-label={t('photo.remove', { index: index + 1 })}
                title={t('photo.remove', { index: index + 1 })}
                onClick={() => void remove(id)}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {ids.length < max && (
        <div className="sr-photo__picks">
          {picker(false)}
          {picker(true)}
        </div>
      )}
      <p className="sr-count">{ids.length} / {max}</p>
      {busy && <p className="sr-hint" role="status">{t('photo.busy')}</p>}
      {error && <p className="sr-error" role="alert">{error}</p>}
    </fieldset>
  );
}
