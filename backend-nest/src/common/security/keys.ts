// Alt anahtar türetme (HKDF-SHA256) ve kör indeks.
//
// Neden: telefon numarası iki ayrı işte kullanılıyor — şifrelenerek saklanıyor (phone_enc) ve
// tekrar kontrolü için aranabilir hâle getiriliyor (phone_bidx). Aynı anahtarı iki farklı
// amaçla kullanmak kriptografide kaçınılan bir şeydir. Ortamda yine TEK anahtar durur
// (APP_ENCRYPTION_KEY, yedeklenmesi gereken tek sır), her kullanım için ondan etiketli bir
// alt anahtar türetilir; alt anahtarlar birbirinden bağımsızdır.
//
// ANAHTAR DEĞİŞTİRİLİRSE: iki alan birlikte yenilenmek zorundadır (şifreli numaralar eski
// anahtarla açılıp yenisiyle yazılır, kör indeks baştan hesaplanır). Anahtar kaybolursa
// numaralar geri alınamaz.
import { createHmac, hkdfSync } from 'node:crypto';

/** Kullanım etiketleri. Yeni bir alan şifrelenecekse buraya yeni etiket eklenir. */
export type AnahtarEtiketi = 'phone-enc' | 'phone-bidx' | 'email-bidx' | 'unsubscribe' | 'invite-token' | 'draft-key' | 'otp-code' | 'comment-text' | 'comment-id' | 'channel-secret' | 'portal-secret' | 'recovery-code' | 'integration-secret';

const ALT_ANAHTAR_UZUNLUK = 32;

/**
 * Ana anahtardan etikete özel alt anahtar üretir. Aynı ana anahtar + aynı etiket
 * her zaman aynı sonucu verir (kör indeksin çalışması buna bağlı).
 */
export function deriveKey(anaAnahtar: Buffer, etiket: AnahtarEtiketi): Buffer {
  // Salt boş: ana anahtar zaten rastgele 32 bayt, ayrıştırmayı "info" (etiket) yapıyor.
  return Buffer.from(hkdfSync('sha256', anaAnahtar, Buffer.alloc(0), etiket, ALT_ANAHTAR_UZUNLUK));
}

/**
 * Kör indeks: aynı değer her zaman aynı çıktıyı verir (tekrar kontrolü ve arama bununla
 * yapılır), ama anahtar olmadan çıktıdan değere dönülemez. Düz özet (sha256) YETMEZ:
 * telefon numarası az sayıda olasılık içerdiği için anahtarsız özet denenerek çözülebilir.
 */
export function blindIndex(deger: string, anahtar: Buffer): Buffer {
  return createHmac('sha256', anahtar).update(deger, 'utf8').digest();
}
