import type { ExecutionContext } from '@nestjs/common';
import { afterEach, expect, it, vi } from 'vitest';
import { RateLimitGuard } from './rate-limit.guard.js';

class TestGuard extends RateLimitGuard {
  protected ayar() {
    return { pencereMs: 5000, enFazla: 2, kapasite: 2 };
  }
}

afterEach(() => { vi.useRealTimers(); });

it('kapasite dolunca etkin sayaçları korur, süresi dolan yeri hemen açar', () => {
  vi.useFakeTimers();
  const guard = new TestGuard();
  const dene = (ip: string) => guard.canActivate({
    switchToHttp: () => ({ getRequest: () => ({ ip }) }),
  } as ExecutionContext);
  dene('a');
  vi.advanceTimersByTime(1000);
  dene('b');
  expect(() => dene('c')).toThrow(expect.objectContaining({ status: 429 }));
  expect(dene('b')).toBe(true);
  expect(() => dene('b')).toThrow();
  vi.advanceTimersByTime(4000);
  expect(dene('c')).toBe(true);
  expect(() => dene('b')).toThrow();
  expect(() => dene('a')).toThrow();
  guard.sifirla();
  expect(dene('a')).toBe(true);
});
