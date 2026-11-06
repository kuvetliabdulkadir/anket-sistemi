// Şifreleme yardımcısı testleri.
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { CryptoKeyError, decrypt, encrypt, loadKey } from './crypto.js';

const anahtar = () => randomBytes(32);

describe('anahtar okuma', () => {
  it('32 baytlık base64 anahtar kabul edilir', () => {
    const b64 = randomBytes(32).toString('base64');
    expect(loadKey(b64)).toHaveLength(32);
  });

  it('anahtar yoksa anlaşılır hata verir', () => {
    expect(() => loadKey(undefined)).toThrow(CryptoKeyError);
    expect(() => loadKey(undefined)).toThrow(/APP_ENCRYPTION_KEY/);
  });

  it('yanlış uzunlukta anahtar reddedilir', () => {
    expect(() => loadKey(randomBytes(16).toString('base64'))).toThrow(/32 bayt/);
  });
});

describe('şifreleme', () => {
  it('şifrelenen metin aynı anahtarla açılır', () => {
    const k = anahtar();
    const metin = 'JBSWY3DPEHPK3PXP';
    expect(decrypt(encrypt(metin, k), k)).toBe(metin);
  });

  it('Türkçe karakterler bozulmaz', () => {
    const k = anahtar();
    const metin = 'çğıöşü ÇĞİÖŞÜ — test';
    expect(decrypt(encrypt(metin, k), k)).toBe(metin);
  });

  it('aynı metin her seferinde farklı şifreli veri üretir (nonce)', () => {
    const k = anahtar();
    expect(encrypt('aynı', k).equals(encrypt('aynı', k))).toBe(false);
  });

  it('şifreli veri düz metni içermez', () => {
    const paket = encrypt('GIZLISECRET', anahtar());
    expect(paket.toString('utf8')).not.toContain('GIZLISECRET');
  });

  it('yanlış anahtarla açılamaz', () => {
    const paket = encrypt('metin', anahtar());
    expect(() => decrypt(paket, anahtar())).toThrow();
  });

  // GCM etiketi kurcalamayı yakalar: tek bayt değişse bile açılmaz.
  it('kurcalanmış veri açılamaz', () => {
    const k = anahtar();
    const paket = encrypt('metin', k);
    paket[paket.length - 1] ^= 0xff;
    expect(() => decrypt(paket, k)).toThrow();
  });

  it('bilinmeyen sürüm baytı reddedilir', () => {
    const k = anahtar();
    const paket = encrypt('metin', k);
    paket[0] = 99;
    expect(() => decrypt(paket, k)).toThrow(/sürüm/);
  });

  it('çok kısa veri reddedilir', () => {
    expect(() => decrypt(Buffer.from([1, 2, 3]), anahtar())).toThrow(/kısa/);
  });
});
