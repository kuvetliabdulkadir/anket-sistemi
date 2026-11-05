// Doldurma uygulamasının API çağrıları (tasarım bölüm 4.0, "Ortak API").
import { apiFetch } from './client';
import type { Answers, FillResolveResponse, OtherTexts } from './types';

/** Link token'ı biçim kontrolü: sunucuya gitmeden önce (güvenlik 11.1) */
export function isValidTokenFormat(token: string): boolean {
  return /^[A-Za-z0-9_-]{8,64}$/.test(token);
}

export const fillApi = {
  /** Linkin durumunu ve anketi getirir */
  resolve: (token: string) => apiFetch<FillResolveResponse>(`/f/${token}`),

  /** Portal kodunu davet oturumuna çevirir; karşılığında doldurma token'ı döner */
  exchange: (code: string) =>
    apiFetch<{ token: string }>(`/f/exchange`, { method: 'POST', body: { code } }),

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
