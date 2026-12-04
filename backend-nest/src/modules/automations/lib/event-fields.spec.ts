import { describe, expect, it } from 'vitest';
import { alanDegeri, tarihiCoz } from './event-fields.js';

describe('olay alanı tarihi', () => {
  it('ISO, Türkçe biçim ve Excel gün sayısı aynı güne çevrilir', () => {
    expect(tarihiCoz('2026-12-04')).toBe('2026-12-04');
    expect(tarihiCoz('04.12.2026')).toBe('2026-12-04');
    expect(tarihiCoz('4/12/2026')).toBe('2026-12-04');
    expect(tarihiCoz('46360')).toBe('2026-12-04');
  });
  it('olmayan gün ve bozuk değer reddedilir', () => {
    expect(tarihiCoz('31.02.2026')).toBeNull();
    expect(tarihiCoz('yarın')).toBeNull();
    expect(alanDegeri('date', [], 'yarın')).toBeUndefined();
    expect(alanDegeri('date', [], 46360)).toBe('2026-12-04');
  });
});
