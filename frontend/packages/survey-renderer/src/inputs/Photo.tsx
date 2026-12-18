// Fotoğraf sorusu: soru ayarına göre fotoğraf ve/veya belge (PDF, Word, Excel, CSV) eklenir.
// Fotoğraf tarayıcıda küçültülür (WebP); belge olduğu gibi gider, içeriği sunucuda denetlenir.
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useTranslation } from '@anket/i18n';
import { Camera, FileText, ImagePlus, ShieldAlert, X } from 'lucide-react';
import { ApiError, discardPhoto, documentInfo, documentViewUrl, pendingPhotoUrl, uploadDocument, uploadPhoto } from '@anket/api';
import { DocumentViewer, PDF_MIME } from '../viewer/DocumentViewer';
import type { QuestionInputProps } from '../types';
import { PhotoViewer } from './PhotoViewer';
import { fileLimits } from '../fileLimits';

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

// Belge: sunucuyla aynı türler ve sınır (backend fill/lib/document.ts)
const DOC_ACCEPT = '.pdf,.docx,.xlsx,.csv,application/pdf,text/csv,'
  + 'application/vnd.openxmlformats-officedocument.wordprocessingml.document,'
  + 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const DOC_EXT = /\.(pdf|docx|xlsx|csv)$/i;
const DOC_LIMIT = 5 * 1024 * 1024;
const boyut = (n: number) =>
  n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} MB`;
/** Uzantıdan tür (yalnız sunucusuz önizlemede; asıl tür sunucunun bayt denetiminden gelir) */
const belgeTuru = (ad: string) => ({
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv',
})[ad.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream';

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
  const [view, setView] = useState<number | null>(null);
  // Belgeler: ad + boyut; fotoğraf olduğu sunucuda doğrulanan kimlikler (taslak yeniden açılınca)
  const [docs, setDocs] = useState<Record<string, { name: string; size: number; mime: string }>>({});
  // Bu oturumda seçilen belgeler: görüntülemede sunucuya gitmeden okunur
  const yerel = useRef(new Map<string, File>());
  const [acik, setAcik] = useState<string | null>(null);
  const [photoChecked, setPhotoChecked] = useState<Record<string, true>>({});
  const asked = useRef(new Set<string>());
  const accept = question.accept?.length ? question.accept : ['photo'];
  const acceptsPhoto = accept.includes('photo');
  const acceptsDoc = accept.includes('document');
  // Fotoğraf ve belge sınırı ayrı; taslaktan gelip türü henüz bilinmeyen kimlik fotoğraf sayılır
  const limits = fileLimits(question);
  const docCount = ids.filter((id) => docs[id]).length;
  const photoCount = ids.length - docCount;
  const photoRoom = limits.photo - photoCount;
  const docRoom = limits.document - docCount;

  // Taslaktan gelen kimliğin belge mi fotoğraf mı olduğu bilinmiyorsa sunucuya sorulur
  useEffect(() => {
    if (!token) return;
    for (const id of ids) {
      if (previews[id] || docs[id] || photoChecked[id] || asked.current.has(id)) continue;
      asked.current.add(id);
      if (!acceptsDoc) { setPhotoChecked((o) => ({ ...o, [id]: true })); continue; }
      documentInfo(token, question.id, id)
        .then((d) => setDocs((o) => ({ ...o, [id]: { name: d.name, size: d.size, mime: d.mime } })))
        .catch(() => setPhotoChecked((o) => ({ ...o, [id]: true })));
    }
  }, [ids.join(','), token, acceptsDoc]); // yalnız kimlik listesi değişince
  async function remove(id: string) {
    pending(1);
    setBusy(true);
    setError('');
    try {
      if (token) await discardPhoto(token, question.id, id);
      setPreviews(({ [id]: removed, ...rest }) => rest);
      setHashes(({ [id]: removed, ...rest }) => rest);
      setDocs(({ [id]: removed, ...rest }) => rest);
      onChange(ids.filter((x) => x !== id));
    } catch {
      setError(t('photo.removeError'));
    } finally {
      pending(-1);
      setBusy(false);
    }
  }
  // Galeriden birden çok fotoğraf ya da belge: kalan hak kadarı sırayla yüklenir; bir dosyadaki hata ötekileri durdurmaz
  async function add(list: FileList | null, kind: 'photo' | 'document' = 'photo') {
    const files = Array.from(list ?? []);
    if (!files.length || busy) return;
    const room = kind === 'document' ? docRoom : photoRoom;
    const turSiniri = kind === 'document' ? limits.document : limits.photo;
    pending(1);
    setBusy(true);
    setError('');
    let current = ids;
    const known = { ...hashes };
    let lastError = files.length > room ? t(kind === 'document' ? 'photo.tooManyDoc' : 'photo.tooMany', { max: turSiniri }) : '';
    try {
      for (const file of files.slice(0, room)) {
        try {
          if (kind === 'document') {
            // Tür ve boyut önce burada; asıl denetim (içerik, makro, gömülü kod) sunucuda
            if (!DOC_EXT.test(file.name)) { lastError = t('photo.docType'); continue; }
            if (file.size > DOC_LIMIT) { lastError = t('photo.docTooBig'); continue; }
            const doc = token
              ? await uploadDocument(token, question.id, file)
              : { id: crypto.randomUUID(), name: file.name, size: file.size, mime: belgeTuru(file.name) };
            if (current.includes(doc.id)) { lastError = t('photo.duplicate'); continue; }
            yerel.current.set(doc.id, file);
            setDocs((old) => ({ ...old, [doc.id]: { name: doc.name, size: doc.size, mime: doc.mime } }));
            current = [...current, doc.id];
            onChange(current);
            continue;
          }
          // Aynı soruya aynı fotoğraf ikinci kez yüklenmez
          const hash = await fingerprint(file);
          if (Object.entries(known).some(([k, h]) => h === hash && current.includes(k))) {
            lastError = t('photo.duplicate');
            continue;
          }
          const blob = await compress(file);
          const { id } = token
            ? await uploadPhoto(token, question.id, blob)
            : { id: crypto.randomUUID() };
          // Sunucu aynı fotoğrafı tanıdı: cevapta zaten varsa uyar, yoksa (yenilemede düşmüşse) yeniden bağla
          if (current.includes(id)) {
            lastError = t('photo.duplicate');
            continue;
          }
          const reader = new FileReader();
          reader.onload = () =>
            setPreviews((old) => ({ ...old, [id]: String(reader.result) }));
          reader.readAsDataURL(blob);
          known[id] = hash;
          setHashes((old) => ({ ...old, [id]: hash }));
          current = [...current, id];
          onChange(current);
        } catch (cause) {
          const code = cause instanceof ApiError ? cause.code : '';
          const status = cause instanceof ApiError ? cause.status : 0;
          lastError = cause instanceof HeicError
            ? t('photo.heic')
            : status === 507
              ? t('photo.quota')
              : code === 'DOCUMENT_UNSAFE'
                ? t('photo.docUnsafe')
                : code === 'DOCUMENT_INVALID'
                  ? t('photo.docInvalid')
                  : status === 413
                    ? t('photo.docTooBig')
                    : t('photo.failed');
        }
      }
    } finally {
      pending(-1);
      setBusy(false);
      setError(lastError);
    }
  }
  // Belgeyi açar: PDF yeni sekmede tarayıcının görüntüleyicisinde, Word/Excel/CSV sistemin penceresinde
  function belgeyiAc(id: string) {
    if (docs[id]!.mime !== PDF_MIME) { setAcik(id); return; }
    const dosya = yerel.current.get(id);
    const url = token ? '/api' + documentViewUrl(token, question.id, id) : dosya ? URL.createObjectURL(dosya) : '';
    if (url) window.open(url, '_blank', 'noopener');
  }
  async function belgeOku(id: string): Promise<ArrayBuffer> {
    const dosya = yerel.current.get(id);
    if (dosya) return dosya.arrayBuffer();
    if (!token) throw new Error('belge yok');
    const res = await fetch('/api' + documentViewUrl(token, question.id, id), { credentials: 'include', redirect: 'error' });
    if (!res.ok) throw new Error(String(res.status));
    return res.arrayBuffer();
  }
  // Önizleme varsa o, yoksa (yenilenen taslak) sunucudaki bekleyen fotoğraf
  // (belge değilse ve fotoğraf olduğu biliniyorsa)
  const src = (id: string) =>
    previews[id] ?? (token && !docs[id] && photoChecked[id] ? '/api' + pendingPhotoUrl(token, question.id, id) : '');
  const shown = ids.filter((id) => src(id));
  const docIds = ids.filter((id) => docs[id]);
  // Gizli dosya girişi; görünen kısım etiketin kendisi (düğme gibi)
  const picker = (mode: 'gallery' | 'camera' | 'document') => (
    <label className="sr-option sr-option--center sr-photo__pick">
      {mode === 'camera' ? <Camera size={18} aria-hidden="true" /> : mode === 'document' ? <FileText size={18} aria-hidden="true" /> : <ImagePlus size={18} aria-hidden="true" />}
      {t(mode === 'camera' ? 'photo.camera' : mode === 'document' ? 'photo.addDoc' : 'photo.add')}
      <input
        className="sr-photo__file"
        type="file"
        accept={mode === 'document' ? DOC_ACCEPT : PHOTO_ACCEPT}
        capture={mode === 'camera' ? 'environment' : undefined}
        multiple={mode !== 'camera'}
        onChange={(e) => {
          void add(e.target.files, mode === 'document' ? 'document' : 'photo');
          e.target.value = '';
        }}
      />
    </label>
  );
  const info = acceptsPhoto && acceptsDoc ? 'photo.infoBoth' : acceptsDoc ? 'photo.infoDoc' : 'photo.info';
  return (
    <>
    <fieldset className="sr-photo" disabled={busy}>
      <p className="sr-hint">{t(info, { max: acceptsDoc && !acceptsPhoto ? limits.document : limits.photo, photo: limits.photo, doc: limits.document })}</p>
      {privacy !== 'named' && (
        <p className="sr-photo__note">
          <ShieldAlert size={16} aria-hidden="true" />
          <span>{t(acceptsPhoto ? 'photo.privacy' : 'photo.docPrivacy')}{acceptsPhoto && acceptsDoc ? ' ' + t('photo.docPrivacy') : ''}</span>
        </p>
      )}
      {docIds.length > 0 && (
        <ul className="sr-doclist">
          {docIds.map((id) => (
            <li key={id} className="sr-doclist__item">
              <FileText size={18} aria-hidden="true" />
              <button type="button" className="sr-doclist__name" aria-label={t('doc.open', { name: docs[id]!.name })}
                onClick={() => belgeyiAc(id)}>{docs[id]!.name}</button>
              <span className="sr-doclist__size">{boyut(docs[id]!.size)}</span>
              <button type="button" className="sr-doclist__remove" aria-label={t('photo.removeDoc', { name: docs[id]!.name })}
                title={t('photo.removeDoc', { name: docs[id]!.name })} onClick={() => void remove(id)}>
                <X size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {shown.length > 0 && (
        <ul className="sr-photo__grid">
          {shown.map((id, index) => (
            <li key={id} className="sr-photo__item">
              {src(id) && (
                <button type="button" className="sr-photo__view" aria-label={t('photo.view', { index: index + 1 })}
                  title={t('photo.view', { index: index + 1 })} onClick={() => setView(shown.indexOf(id))}>
                  <img referrerPolicy="no-referrer" src={src(id)} alt="" />
                </button>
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
      {(photoRoom > 0 || docRoom > 0) && (
        <div className="sr-photo__picks">
          {photoRoom > 0 && picker('gallery')}
          {photoRoom > 0 && picker('camera')}
          {docRoom > 0 && picker('document')}
        </div>
      )}
      <p className="sr-count">
        {acceptsPhoto && acceptsDoc
          ? t('photo.countBoth', { photo: photoCount, photoMax: limits.photo, doc: docCount, docMax: limits.document })
          : `${ids.length} / ${limits.photo + limits.document}`}
      </p>
      {busy && <p className="sr-hint" role="status">{t('photo.busy')}</p>}
      {error && <p className="sr-error" role="alert">{error}</p>}
    </fieldset>
    {view !== null && shown[view] && (
      <PhotoViewer srcs={shown.map(src)} index={view} onIndex={setView} onClose={() => setView(null)} />
    )}
    {acik && docs[acik] && (
      <DocumentViewer name={docs[acik].name} mime={docs[acik].mime} load={() => belgeOku(acik)} onClose={() => setAcik(null)} />
    )}
    </>
  );
}
