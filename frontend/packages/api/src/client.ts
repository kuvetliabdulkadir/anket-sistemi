// API'ye istek atan küçük yardımcı. Tüm ekranlar bunu kullanır.
// Hata olursa ApiError fırlatır; ekran hata kodunu Türkçe metne çevirir.
import type { ApiErrorBody } from './types';

const BASE = '/api';

export class ApiError extends Error {
  constructor(
    public status: number, // HTTP durum kodu (0 = bağlantı yok)
    public code: string, // ör. INVITATION_EXPIRED
    public fields?: Record<string, string>,
  ) {
    super(code);
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** Aynı işlem iki kez gitmesin diye tekillik anahtarı (çift tıklama, yeniden deneme) */
  idempotencyKey?: string;
  signal?: AbortSignal;
}

export async function apiFetch<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  // Dosya yüklemede (FormData) içerik tipini tarayıcı kendisi yazar
  const isForm = opts.body instanceof FormData;
  if (opts.body !== undefined && !isForm) headers['Content-Type'] = 'application/json';
  if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;

  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method: opts.method ?? 'GET',
      headers,
      body: isForm ? (opts.body as FormData) : opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      credentials: 'include', // oturum çerezi
      signal: opts.signal,
    });
  } catch {
    // Ağ yok / sunucuya ulaşılamadı
    throw new ApiError(0, 'NETWORK_ERROR');
  }

  if (res.status === 204) return undefined as T;

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = (data ?? {}) as Partial<ApiErrorBody>;
    // Nginx hız sınırı gövdesiz 429 döner: kod yoksa da "çok fazla deneme" sayılır
    const kod = err.code ?? (res.status === 429 ? 'RATE_LIMITED' : 'SERVER_ERROR');
    throw new ApiError(res.status, kod, err.fields);
  }
  return data as T;
}

/** Yeni tekillik anahtarı üretir (tarayıcının güvenli rastgele üreticisi) */
export function newIdempotencyKey(): string {
  return crypto.randomUUID();
}
