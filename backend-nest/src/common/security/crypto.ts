// Uygulama katmanı şifreleme (AES-256-GCM). TOTP secret'ı ve ileride telefon numarası
// bununla şifrelenir; veritabanında düz metin tutulmaz.
//
// Anahtar ortamdan gelir (APP_ENCRYPTION_KEY, base64, 32 bayt). Anahtar kaybolursa
// şifreli veriler açılamaz — yedeklenmesi gerekir.
//
// Biçim: [1 bayt sürüm][12 bayt nonce][şifreli metin + 16 bayt etiket]
// Sürüm baytı ileride anahtar/algoritma değişirse eski kayıtların okunmasını sağlar.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const SURUM = 1;
const NONCE_UZUNLUK = 12;
const ETIKET_UZUNLUK = 16;

export class CryptoKeyError extends Error {}

/** Ortamdaki anahtarı okur ve doğrular. */
export function loadKey(base64?: string): Buffer {
  if (!base64) {
    throw new CryptoKeyError(
      'APP_ENCRYPTION_KEY tanımlı değil. Üretmek için: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'base64\'))"',
    );
  }
  const key = Buffer.from(base64, 'base64');
  if (key.length !== 32) {
    throw new CryptoKeyError(`APP_ENCRYPTION_KEY 32 bayt olmalı (şu an ${key.length} bayt).`);
  }
  return key;
}

/** Düz metni şifreler. */
export function encrypt(duzMetin: string, key: Buffer): Buffer {
  const nonce = randomBytes(NONCE_UZUNLUK);
  const cipher = createCipheriv('aes-256-gcm', key, nonce, { authTagLength: ETIKET_UZUNLUK });
  const sifreli = Buffer.concat([cipher.update(duzMetin, 'utf8'), cipher.final()]);
  // Etiket (GCM auth tag) veriyle birlikte saklanır: bozulma/kurcalama anlaşılır.
  return Buffer.concat([Buffer.from([SURUM]), nonce, sifreli, cipher.getAuthTag()]);
}

/** Şifreli veriyi açar. Anahtar yanlışsa veya veri kurcalanmışsa hata fırlatır. */
export function decrypt(paket: Buffer, key: Buffer): string {
  if (paket.length < 1 + NONCE_UZUNLUK + ETIKET_UZUNLUK) {
    throw new CryptoKeyError('Şifreli veri beklenenden kısa.');
  }
  const surum = paket[0];
  if (surum !== SURUM) {
    throw new CryptoKeyError(`Bilinmeyen şifreleme sürümü: ${surum}`);
  }

  const nonce = paket.subarray(1, 1 + NONCE_UZUNLUK);
  const etiket = paket.subarray(paket.length - ETIKET_UZUNLUK);
  const sifreli = paket.subarray(1 + NONCE_UZUNLUK, paket.length - ETIKET_UZUNLUK);

  const decipher = createDecipheriv('aes-256-gcm', key, nonce, { authTagLength: ETIKET_UZUNLUK });
  decipher.setAuthTag(etiket);
  return Buffer.concat([decipher.update(sifreli), decipher.final()]).toString('utf8');
}

/** Ham sha256 özeti (token ve dosya parmak izi kolonları; metin utf8 okunur). */
export function sha256(deger: string): Buffer {
  return createHash('sha256').update(deger, 'utf8').digest();
}
