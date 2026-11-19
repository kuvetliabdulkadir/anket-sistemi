// Oturum çerezinin ayarları tek yerde. Karar 13: panel ve anket ayrı alan adlarında,
// bu yüzden çereze Domain YAZILMAZ — çerez yalnız panelin kendi alan adına gider ve
// doldurma sayfasındaki bir XSS panel oturumunu çalamaz.
import type { CookieOptions } from 'express';

/** Çerez adı. Tarayıcıda görünür, içeriği iam.sessions.id (rastgele uuid). */
export const SESSION_COOKIE = 'anket_session';

/** Oturum süresi: 8 saat (bir iş günü). */
export const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

/**
 * Çerez ayarları.
 * - httpOnly: JavaScript okuyamaz (XSS'te çerez çalınamaz).
 * - sameSite 'lax': başka siteden gelen POST'larda çerez gönderilmez (CSRF).
 * - secure: üretimde yalnız https üzerinden gider; yerelde http ile çalışmak için kapalı.
 */
export function sessionCookieOptions(production: boolean): CookieOptions {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: production,
    path: '/',
    maxAge: SESSION_TTL_MS,
  };
}
