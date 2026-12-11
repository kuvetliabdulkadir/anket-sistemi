import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatRelative } from './index';

describe('formatRelative', () => {
  const NOW = new Date('2026-12-11T10:00:00Z').getTime();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const shift = (ms: number) => new Date(NOW + ms).toISOString();
  const DAY = 86_400_000;

  it('şimdi, dün ve yarın ifadelerini korur', () => {
    expect(formatRelative(shift(-10_000))).toBe('şimdi');
    expect(formatRelative(shift(-DAY))).toBe('dün');
    expect(formatRelative(shift(DAY))).toBe('yarın');
  });

  it('2 gün ve sonrasında evvelsi gün / öbür gün yerine sayısal yazar', () => {
    expect(formatRelative(shift(-2 * DAY))).toBe('2 gün önce');
    expect(formatRelative(shift(2 * DAY))).toBe('2 gün sonra');
    expect(formatRelative(shift(-5 * DAY))).toBe('5 gün önce');
  });
});
