// Hassas izni olanın 2FA kurma zorunluluğu açık mı?
// Varsayılan açık. Geliştirmede .env'de TOTP_ENFORCE=false ile kapatılır
// (deneme hesaplarıyla gezerken kod sormasın). Canlıda etkisiz.
export function totpZorunluMu(): boolean {
  if (process.env.NODE_ENV === 'production') return true;
  return process.env.TOTP_ENFORCE !== 'false';
}
