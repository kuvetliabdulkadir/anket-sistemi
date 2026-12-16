// Kurum kapsamı varsayılanı: bağlam yoksa ya da kurum bağlanmadıysa erişim yok; tam yetki yalnız runAsSystem ile.
import { describe, expect, it } from 'vitest';
import { bindLinkTenant, bindTenant, databaseScope, requestContext, runAsSystem } from './tenant-context.js';

const istekte = <T>(fn: () => Promise<T>): Promise<T> =>
  new Promise((resolve, reject) => requestContext(null as never, null as never, () => void fn().then(resolve, reject)));

describe('tenant-context', () => {
  it('bağlam dışında ve kurum bağlanmamış istekte erişim yok', async () => {
    expect(databaseScope()).toBe('');
    expect(await istekte(async () => databaseScope())).toBe('');
  });

  it('istekte bağlanan kurum kapsam olur, başka kuruma geçilemez', async () => {
    await istekte(async () => {
      bindTenant('7');
      expect(databaseScope()).toBe('7');
      expect(() => bindTenant('8')).toThrow();
    });
  });

  it('runAsSystem yalnız kendi içinde sistem kapsamı açar', async () => {
    await istekte(async () => {
      expect(await runAsSystem(async () => databaseScope())).toBe('system');
      expect(databaseScope()).toBe('');
      bindTenant('5');
      expect(await runAsSystem(async () => databaseScope())).toBe('system');
      expect(databaseScope()).toBe('5');
    });
  });

  it('sistem işinde bağlantı kurumu kapsamı daraltmaz, kurum bağlanamaz', async () => {
    await runAsSystem(async () => {
      bindLinkTenant('3');
      expect(databaseScope()).toBe('system');
      expect(() => bindTenant('3')).toThrow();
    });
  });

  it('bağlantı kurumu istekte kapsamı daraltır, bağlam dışında etkisizdir', async () => {
    bindLinkTenant('4');
    expect(databaseScope()).toBe('');
    expect(await istekte(async () => (bindLinkTenant('4'), databaseScope()))).toBe('4');
  });
});
