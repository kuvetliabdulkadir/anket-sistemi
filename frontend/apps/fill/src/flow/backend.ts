// Doldurma akışının sunucuyla konuştuğu işlemler.
// Normalde gerçek API (httpBackend); önizlemede hiçbir şeyi kaydetmeyen sahte sürüm (previewBackend).
import { fillApi, type Answers, type FillResolveResponse, type FillSurvey, type OtherTexts } from '@anket/api';

export interface FillBackend {
  resolve: () => Promise<FillResolveResponse>;
  /** "Başla": linki bu cihaza bağlar (ilk kez) ya da aynı cihazda devam eder */
  open: () => Promise<FillResolveResponse>;
  acquireLease: () => Promise<{ leaseId: string }>;
  heartbeat: (leaseId: string) => Promise<void>;
  saveDraft: (draft: { answers: Answers; other: OtherTexts; position: number }) => Promise<void>;
  submit: (body: { answers: Answers; other: OtherTexts }, idempotencyKey: string) => Promise<void>;
}

/** Gerçek link: her işlem sunucuya gider */
export function httpBackend(token: string): FillBackend {
  return {
    resolve: () => fillApi.resolve(token),
    open: () => fillApi.open(token),
    acquireLease: () => fillApi.acquireLease(token),
    heartbeat: (leaseId) => fillApi.heartbeat(token, leaseId),
    saveDraft: (draft) => fillApi.saveDraft(token, draft),
    submit: (body, key) => fillApi.submit(token, body, key),
  };
}

/** Önizleme: anket panelden gelir; kilit, taslak ve gönderim yalnız taklittir (cevaplar kaydedilmez) */
export function previewBackend(survey: FillSurvey): FillBackend {
  const ok = () => Promise.resolve();
  return {
    resolve: () => Promise.resolve({ status: 'ok', survey }),
    open: () => Promise.resolve({ status: 'ok', survey }),
    acquireLease: () => Promise.resolve({ leaseId: 'preview' }),
    heartbeat: ok,
    saveDraft: ok,
    submit: ok,
  };
}
