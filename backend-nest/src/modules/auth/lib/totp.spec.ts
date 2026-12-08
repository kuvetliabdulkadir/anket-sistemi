// TOTP ve kurtarma kodu testleri. Veritabanı gerekmez.
import { createHash } from 'node:crypto';
import { generateSync } from 'otplib';
import { describe, expect, it } from 'vitest';
import {
  createRecoveryCodes,
  createTotpSetup,
  hashRecoveryCode,
  normalizeRecoveryCode,
  recoveryCodeMatches,
  verifyTotp,
  KURTARMA_KODU_SAYISI,
} from './totp.js';

describe('TOTP kurulumu', () => {
  it('secret ve otpauth adresi üretir', () => {
    const k = createTotpSetup('ad@ornek.com');
    expect(k.secret).toMatch(/^[A-Z2-7]{16,}$/); // base32
    expect(k.uri).toMatch(/^otpauth:\/\/totp\//);
    expect(k.uri).toContain(`secret=${k.secret}`);
  });

  it('uygulamada görünen ad şirket adı; boşsa varsayılan', () => {
    expect(createTotpSetup('a@b.c', 'Deneme A.Ş.').uri).toContain('issuer=Deneme%20A.%C5%9E.');
    expect(createTotpSetup('a@b.c', '  ').uri).toContain('issuer=Anket%20Sistemi');
  });

  it('her kurulum farklı secret üretir', () => {
    expect(createTotpSetup('a@b.c').secret).not.toBe(createTotpSetup('a@b.c').secret);
  });

  it('e-posta adreste etiket olarak geçer', () => {
    // '@' adres içinde kodlanmış olmalı.
    expect(createTotpSetup('ad@ornek.com').uri).toContain('ad%40ornek.com');
  });
});

describe('TOTP doğrulama', () => {
  it('doğru kod kabul edilir ve zaman adımı döner', () => {
    const { secret } = createTotpSetup('a@b.c');
    const sonuc = verifyTotp(secret, generateSync({ secret }), null);
    expect(sonuc.valid).toBe(true);
    // Birleşim tipi: geçerli dalda timeStep dolu.
    if (sonuc.valid) expect(sonuc.timeStep).toBeTypeOf('number');
  });

  it('yanlış kod reddedilir', () => {
    const { secret } = createTotpSetup('a@b.c');
    expect(verifyTotp(secret, '000000', null).valid).toBe(false);
  });

  it('başka secret ile üretilen kod reddedilir', () => {
    const a = createTotpSetup('a@b.c');
    const b = createTotpSetup('a@b.c');
    expect(verifyTotp(a.secret, generateSync({ secret: b.secret }), null).valid).toBe(false);
  });

  it('6 haneden farklı giriş reddedilir', () => {
    const { secret } = createTotpSetup('a@b.c');
    for (const kotu of ['', '12345', '1234567', 'abcdef', '12 34']) {
      expect(verifyTotp(secret, kotu, null).valid).toBe(false);
    }
  });

  it('boşluklu yazılan kod kabul edilir', () => {
    const { secret } = createTotpSetup('a@b.c');
    const kod = generateSync({ secret });
    const boslukla = `${kod.slice(0, 3)} ${kod.slice(3)}`;
    expect(verifyTotp(secret, boslukla, null).valid).toBe(true);
  });

  // Tekrar koruması: aynı kod ikinci kez geçmemeli.
  it('kabul edilmiş zaman adımı ikinci kez geçmez', () => {
    const { secret } = createTotpSetup('a@b.c');
    const kod = generateSync({ secret });
    const ilk = verifyTotp(secret, kod, null);
    expect(ilk.valid).toBe(true);
    if (!ilk.valid) return;
    expect(verifyTotp(secret, kod, ilk.timeStep).valid).toBe(false);
  });

  it('daha eski zaman adımı verilmişse kod yine geçer', () => {
    const { secret } = createTotpSetup('a@b.c');
    const kod = generateSync({ secret });
    const ilk = verifyTotp(secret, kod, null);
    if (!ilk.valid) throw new Error('ilk doğrulama geçmeliydi');
    expect(verifyTotp(secret, kod, ilk.timeStep - 5).valid).toBe(true);
  });
});

describe('kurtarma kodları', () => {
  const ANAHTAR = Buffer.alloc(32, 7);

  it('8 kod üretir, biçim 4-4-4', () => {
    const kodlar = createRecoveryCodes();
    expect(kodlar).toHaveLength(KURTARMA_KODU_SAYISI);
    for (const k of kodlar) expect(k).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
  });

  it('kodlar birbirinden farklı', () => {
    const kodlar = createRecoveryCodes(20);
    expect(new Set(kodlar).size).toBe(20);
  });

  // Karışması kolay harfler alfabede olmamalı.
  it('karışan harfler (l, 1, o, 0, i) kullanılmaz', () => {
    const hepsi = createRecoveryCodes(50).join('');
    for (const harf of ['l', '1', 'o', '0', 'i']) expect(hepsi).not.toContain(harf);
  });

  it('büyük harf ve tiresiz yazım aynı kabul edilir', () => {
    const [kod] = createRecoveryCodes(1);
    const ozet = hashRecoveryCode(kod!, ANAHTAR);
    expect(recoveryCodeMatches(kod!.toUpperCase(), ozet, ANAHTAR)).toBe(true);
    expect(recoveryCodeMatches(kod!.replace('-', ''), ozet, ANAHTAR)).toBe(true);
    expect(recoveryCodeMatches(` ${kod!} `, ozet, ANAHTAR)).toBe(true);
  });

  it('yanlış kod eşleşmez', () => {
    const [a, b] = createRecoveryCodes(2);
    expect(recoveryCodeMatches(b!, hashRecoveryCode(a!, ANAHTAR), ANAHTAR)).toBe(false);
  });

  it('normalleştirme biçimi korur', () => {
    expect(normalizeRecoveryCode('AB2C-D3EF')).toBe('ab2c-d3ef');
    expect(normalizeRecoveryCode('ab2cd3ef')).toBe('ab2c-d3ef');
  });

  it('eski 4-4 biçimi de normalleşir', () => {
    expect(normalizeRecoveryCode('AB2CD3EFGH45')).toBe('ab2c-d3ef-gh45');
  });

  // O9: özet anahtarlı; veritabanı tek başına sızarsa düz sha256 ile denenemez.
  it('özet anahtara bağlı: başka anahtarla eşleşmez, düz sha256 değildir', () => {
    const [kod] = createRecoveryCodes(1);
    const ozet = hashRecoveryCode(kod!, ANAHTAR);
    expect(recoveryCodeMatches(kod!, ozet, Buffer.alloc(32, 8))).toBe(false);
    const duz = createHash('sha256').update(kod!, 'utf8').digest();
    expect(ozet.equals(duz)).toBe(false);
  });

  it('8 Aralık öncesi anahtarsız özetli kod çalışmaya devam eder', () => {
    const eski = 'ab2c-d3ef';
    const eskiOzet = createHash('sha256').update(eski, 'utf8').digest();
    expect(recoveryCodeMatches('AB2CD3EF', eskiOzet, ANAHTAR)).toBe(true);
    expect(recoveryCodeMatches('ab2c-d3eg', eskiOzet, ANAHTAR)).toBe(false);
  });

  it('özet kodu geri vermez (tek yönlü)', () => {
    const [kod] = createRecoveryCodes(1);
    const ozet = hashRecoveryCode(kod!, ANAHTAR);
    expect(ozet).toHaveLength(32);
    expect(ozet.toString('utf8')).not.toContain(kod!);
  });
});
