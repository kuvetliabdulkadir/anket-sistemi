// Her e2e dosyasından önce: Nest uygulamasının havuzu RLS'e takılan test rolüyle açılır.
// Test verisini yazan pg havuzları DATABASE_URL (sahip rol) ile kalır. Böylece runAsSystem ile
// açılmayan bir kurumlar arası iş testte boş sonuç ya da yetki hatası olarak görünür.
import { NestApplicationContext } from '@nestjs/core';
import { vi } from 'vitest';
import { runAsSystem } from '../../src/db/tenant-context.js';

vi.mock('../../src/db/kysely.js', async (asil) => {
  const m = await asil<typeof import('../../src/db/kysely.js')>();
  return {
    ...m,
    createDatabase: (_url: string, ...rest: [number?, number?]) =>
      m.createDatabase(process.env.TEST_APP_DATABASE_URL!, ...rest),
  };
});

// Testin modul.get / app.get ile aldığı servisleri doğrudan çağırması zamanlayıcı gibi güvenilir
// bir iç çağrıdır: sistem kapsamında çalışır. Uygulamanın kendi bağımlılıkları bu yoldan geçmez;
// HTTP istekleri ve arka plan işleri gerçek kapsamla çalışır.
const asilGet = NestApplicationContext.prototype.get;
// Aynı servis her seferinde aynı vekille döner (toBe karşılaştırmaları bozulmasın).
const vekiller = new WeakMap<object, object>();
NestApplicationContext.prototype.get = function (this: NestApplicationContext, ...args: unknown[]) {
  const nesne = (asilGet as (...a: unknown[]) => unknown).apply(this, args);
  if (!nesne || typeof nesne !== 'object') return nesne;
  // Uygulama kodu (ör. body-limits.ts) app.get ile servis alırsa sarılmaz: orada eksik runAsSystem yakalanmalı.
  const cagiran = new Error().stack?.split('\n')[2] ?? '';
  if (/[\\/]src[\\/]/.test(cagiran)) return nesne;
  const onceki = vekiller.get(nesne);
  if (onceki) return onceki;
  const vekil = new Proxy(nesne, {
    get(hedef, ad, alici) {
      const deger = Reflect.get(hedef, ad, alici);
      if (typeof deger !== 'function' || ad === 'constructor') return deger;
      // Eşzamanlı metotların dönüşü olduğu gibi kalır (AsyncLocalStorage.run değeri aynen döner).
      return (...a: unknown[]) => runAsSystem(() => deger.apply(hedef, a) as Promise<unknown>);
    },
  });
  vekiller.set(nesne, vekil);
  return vekil;
} as typeof asilGet;
