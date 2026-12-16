// Veritabanı kurum kapsamı (RLS). kysely.ts her bağlantıda databaseScope() değerini anket.tenant'a yazar.
// Varsayılan "erişim yok": kurum bağlanmadıysa ya da bağlam koptuysa sorgular hiçbir kurum satırı görmez.
// Tüm kurumları gören işler bunu runAsSystem ile açıkça ister.
import { AsyncLocalStorage } from 'node:async_hooks';
import type { NextFunction, Request, Response } from 'express';

const context = new AsyncLocalStorage<{ tenantId?: string; system?: boolean }>();

export function requestContext(_req: Request, _res: Response, next: NextFunction) {
  context.run({}, next);
}

// Yalnız veritabanında çözülen kimlikten çağrılır. İstek başlığı kullanılmaz.
export function bindTenant(tenantId: string) {
  const state = context.getStore();
  if (!state || state.system || !/^[1-9]\d*$/.test(tenantId) || (state.tenantId && state.tenantId !== tenantId)) {
    throw new Error('Geçersiz kurum bağlamı');
  }
  state.tenantId = tenantId;
}

// Bağlantıdan bulunan kurum. Sistem işinde (zamanlayıcı) kapsam daraltılmaz.
export function bindLinkTenant(tenantId: string) {
  const state = context.getStore();
  if (state && !state.system) bindTenant(tenantId);
}

// Giriş, bağlantı çözümleme, webhook ve zamanlayıcı gibi kurumlar arası işler.
// İçeride açılan işlem ve bağlantılar sistem kapsamında kalır; dönüşte önceki kapsama geçilir.
export function runAsSystem<T>(fn: () => Promise<T>): Promise<T> {
  return context.run({ system: true }, fn);
}

export function databaseScope(): string {
  const state = context.getStore();
  if (state?.tenantId) return state.tenantId;
  return state?.system ? 'system' : '';
}
