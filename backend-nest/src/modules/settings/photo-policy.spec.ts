import { afterEach, describe, expect, it } from 'vitest';
import { photoLimitBytes } from './photo-policy.js';

describe('photoLimitBytes', () => {
  const prev = process.env.PHOTO_SINIR_GB;

  afterEach(() => {
    if (prev === undefined) delete process.env.PHOTO_SINIR_GB;
    else process.env.PHOTO_SINIR_GB = prev;
  });

  it('returns null (unlimited) when unset, empty, invalid, or <= 0', () => {
    delete process.env.PHOTO_SINIR_GB;
    expect(photoLimitBytes()).toBeNull();

    for (const val of ['', '  ', '0', '-5', 'abc', 'Infinity']) {
      process.env.PHOTO_SINIR_GB = val;
      expect(photoLimitBytes()).toBeNull();
    }
  });

  it('converts positive GB values to bytes', () => {
    process.env.PHOTO_SINIR_GB = '2';
    expect(photoLimitBytes()).toBe(2 * 1024 * 1024 * 1024);

    process.env.PHOTO_SINIR_GB = '0.5';
    expect(photoLimitBytes()).toBe(512 * 1024 * 1024);
  });
});
