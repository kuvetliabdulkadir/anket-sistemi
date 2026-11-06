// Oturum çerezi ayarları testleri. Bu ayarlar güvenliğin bir parçası olduğu için
// yanlışlıkla gevşetilmesini test yakalar.
import { describe, expect, it } from 'vitest';
import { SESSION_TTL_MS, sessionCookieOptions } from './cookie.js';

describe('oturum çerezi', () => {
  it('her ortamda httpOnly ve SameSite=Lax', () => {
    for (const uretim of [true, false]) {
      const o = sessionCookieOptions(uretim);
      expect(o.httpOnly).toBe(true);
      expect(o.sameSite).toBe('lax');
    }
  });

  it('secure yalnız üretimde açık', () => {
    expect(sessionCookieOptions(true).secure).toBe(true);
    expect(sessionCookieOptions(false).secure).toBe(false);
  });

  // Karar 13: çerez yalnız panelin kendi alan adına gitmeli; Domain verilirse
  // alt alan adları da çerezi görür ve doldurma sayfası panel oturumunu çalabilir.
  it('Domain ayarlanmaz (alt alan adlarına sızmasın)', () => {
    expect(sessionCookieOptions(true).domain).toBeUndefined();
  });

  it('süre 8 saat', () => {
    expect(SESSION_TTL_MS).toBe(8 * 60 * 60 * 1000);
    expect(sessionCookieOptions(true).maxAge).toBe(SESSION_TTL_MS);
  });
});
