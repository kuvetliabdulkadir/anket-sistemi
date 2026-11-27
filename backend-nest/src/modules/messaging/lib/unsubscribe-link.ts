// "Abonelikten çık" bağlantısı (çok kanallı 4. adım, 27 Kasım) — saf yardımcılar.
//
// Token SAKLANMAZ: "kişiId.HMAC(anahtar, 'unsubscribe:kişiId')". Anahtar olmadan üretilemez, kişi
// kimliği değiştirilirse imza tutmaz. Süresiz: yalnız o kişinin e-posta iznini kapatabilir
// (açamaz), sızması zarar vermez. Bağlantı sayfa açar; izni sayfadaki düğme (POST) kapatır —
// e-posta tarayıcıları bağlantıyı kendiliğinden açsa da izin kapanmaz.
import { createHmac, timingSafeEqual } from 'node:crypto';

const imza = (anahtar: Buffer, kisiId: string) =>
  createHmac('sha256', anahtar)
    .update(`unsubscribe:${kisiId}`, 'utf8')
    .digest('base64url');

export function abonelikToken(anahtar: Buffer, kisiId: string): string {
  return `${kisiId}.${imza(anahtar, kisiId)}`;
}

/** Token geçerliyse kişi kimliği, değilse null (sabit sürede karşılaştırılır). */
export function abonelikKisi(anahtar: Buffer, token: string): string | null {
  const m = /^(\d{1,18})\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (!m) return null;
  const beklenen = Buffer.from(imza(anahtar, m[1]!));
  const gelen = Buffer.from(m[2]!);
  return beklenen.length === gelen.length && timingSafeEqual(beklenen, gelen)
    ? m[1]!
    : null;
}

/** Postaya konan sayfa adresi (doldurma uygulamasında). */
export function abonelikLinki(tabanUrl: string, token: string): string {
  return `${tabanUrl.replace(/\/+$/, '')}/abonelik/${token}`;
}
