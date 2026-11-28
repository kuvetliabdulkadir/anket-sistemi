// Hassas izni olanın 2FA kurma zorunluluğu açık mı?
// Varsayılan açık. Geliştirmede .env'de TOTP_ENFORCE=false ile kapatılır
// (deneme hesaplarıyla gezerken kod sormasın). Canlıda etkisiz.
export function totpZorunluMu(): boolean {
  if (process.env.NODE_ENV === 'production') return true;
  return process.env.TOTP_ENFORCE !== 'false';
}

/**
 * Süper yönetici uçları için 2FA şartı (28 Kasım güvenlik). Canlıda HER ZAMAN açık.
 * Geliştirme/testte totpZorunluMu() ile birlikte; e2e takımının eski süper yönetici hesapları
 * 2FA'sız kurulduğu için vitest.config.e2e.ts bunu kapatır, kuralı ayrı test açarak dener.
 */
export function superTotpZorunluMu(): boolean {
  if (process.env.NODE_ENV === 'production') return true;
  return totpZorunluMu() && process.env.SUPERADMIN_TOTP_ENFORCE !== 'false';
}
