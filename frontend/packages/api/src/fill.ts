// Doldurma uygulamasının API çağrıları (tasarım bölüm 4.0, "Ortak API").
import { apiFetch } from './client';
import type { Answers, FillResolveResponse, OtherTexts } from './types';

export function pendingPhotoUrl(token: string, key: string, id: string) {
  return '/f/' + encodeURIComponent(token) + '/photos/' + encodeURIComponent(key) + '/' + encodeURIComponent(id);
}

export function discardPhoto(token: string, key: string, id: string) {
  return apiFetch<void>(pendingPhotoUrl(token, key, id), { method: 'DELETE' });
}

export function uploadPhoto(token:string, key:string, photo:Blob) {
  const body = new FormData();
  body.append('photo',photo,'photo.webp');
  // duplicate: aynı soruda aynı fotoğraf zaten vardı, var olanın kimliği döndü
  return apiFetch<{id:string; duplicate?:boolean}>(`/f/${encodeURIComponent(token)}/photos/${encodeURIComponent(key)}`,{method:'POST',body});
}

/** Yüklenen / bekleyen belgenin bilgisi */
export interface UploadedDocument {
  id: string;
  name: string;
  mime: string;
  size: number;
  duplicate?: boolean;
}

/** Fotoğraf sorusuna belge (PDF, Word, Excel, CSV) yükler; tür ve güvenlik sunucuda denetlenir. */
export function uploadDocument(token: string, key: string, file: File) {
  const body = new FormData();
  body.append('document', file, file.name);
  return apiFetch<UploadedDocument>(`/f/${encodeURIComponent(token)}/documents/${encodeURIComponent(key)}`, { method: 'POST', body });
}

/** Taslak yeniden açılınca bekleyen belgenin adı/boyutu */
export function documentInfo(token: string, key: string, id: string) {
  return apiFetch<Omit<UploadedDocument, 'id'>>(`/f/${encodeURIComponent(token)}/documents/${encodeURIComponent(key)}/${encodeURIComponent(id)}`);
}

export function isValidTokenFormat(token: string): boolean {
  return /^[A-Za-z0-9_-]{8,64}$/.test(token);
}

/** Abonelikten çık (e-posta daveti altındaki bağlantı; girişsiz). GET değiştirmez, POST izni kapatır. */
export const unsubscribeApi = {
  status: (token: string) => apiFetch<{ emailOk: boolean }>(`/abonelik/${encodeURIComponent(token)}`),
  confirm: (token: string) =>
    apiFetch<{ emailOk: false }>(`/abonelik/${encodeURIComponent(token)}`, { method: 'POST' }),
};

export const fillApi = {
  /** Linkin durumunu ve anketi getirir */
  resolve: (token: string) => apiFetch<FillResolveResponse>(`/f/${token}`),

  /** "Başla": linki bu cihaza bağlar (GET bağlamaz; e-posta tarayıcısı kişinin yerine geçmesin) */
  open: (token: string) => apiFetch<FillResolveResponse>(`/f/${token}/open`, { method: 'POST' }),

  /** "Aynı anda tek cihaz" kilidini alır */
  acquireLease: (token: string) =>
    apiFetch<{ leaseId: string }>(`/f/${token}/lease`, { method: 'POST' }),

  /** Kilidi yeniler (sayfa açıkken 30 sn'de bir) */
  heartbeat: (token: string, leaseId: string) =>
    apiFetch<void>(`/f/${token}/lease/heartbeat`, { method: 'POST', body: { leaseId } }),

  /** Başka cihazdan devralma: SMS kodu ister */
  requestTakeover: (token: string) =>
    apiFetch<void>(`/f/${token}/takeover/request`, { method: 'POST' }),

  /** Devralma kodunu doğrular, yeni kilit döner */
  verifyTakeover: (token: string, code: string) =>
    apiFetch<{ leaseId: string }>(`/f/${token}/takeover/verify`, { method: 'POST', body: { code } }),

  /** Yarım cevabı kaydeder (sunucuda şifreli tutulur) */
  saveDraft: (token: string, draft: { answers: Answers; other: OtherTexts; position: number }) =>
    apiFetch<void>(`/f/${token}/draft`, { method: 'PUT', body: draft }),

  /** Cevapları gönderir; aynı anahtarla tekrar gönderim çift kayıt oluşturmaz */
  submit: (token: string, body: { answers: Answers; other: OtherTexts }, idempotencyKey: string) =>
    apiFetch<void>(`/f/${token}/submit`, { method: 'POST', body, idempotencyKey }),
};

/** Bekleyen belgenin içeriği (PDF yeni sekmede açılır; diğerleri görüntüleyicide okunur) */
export function documentViewUrl(token: string, key: string, id: string) {
  return `/f/${encodeURIComponent(token)}/documents/${encodeURIComponent(key)}/${encodeURIComponent(id)}/view`;
}
