// Parola özetleme ve güç kuralı testleri. Veritabanı gerekmez.
import { describe, expect, it } from 'vitest';
import { hashPassword, isStrongEnough, verifyPassword } from './password.js';

describe('parola özeti', () => {
  it('özetlenen parola kendisiyle doğrulanır', async () => {
    const ozet = await hashPassword('Parola1234');
    expect(await verifyPassword('Parola1234', ozet)).toBe(true);
  });

  it('yanlış parola doğrulanmaz', async () => {
    const ozet = await hashPassword('Parola1234');
    expect(await verifyPassword('Parola1235', ozet)).toBe(false);
  });

  it('aynı parolanın iki özeti farklıdır (tuz)', async () => {
    expect(await hashPassword('Parola1234')).not.toBe(await hashPassword('Parola1234'));
  });

  it('özet argon2id biçiminde', async () => {
    expect(await hashPassword('Parola1234')).toMatch(/^\$argon2id\$/);
  });

  // Temizlenmiş kullanıcıda password NULL olabilir; doğrulama hata fırlatmadan false dönmeli.
  it('özet yoksa veya bozuksa hata fırlatmaz', async () => {
    expect(await verifyPassword('x', null)).toBe(false);
    expect(await verifyPassword('x', 'bu bir özet değil')).toBe(false);
  });
});

describe('parola güç kuralı', () => {
  it('10 karakterden kısa parola kabul edilmez', () => {
    expect(isStrongEnough('Kisa123')).toBe(false);
  });

  it('rakamsız parola kabul edilmez', () => {
    expect(isStrongEnough('sadeceharfler')).toBe(false);
  });

  it('harfsiz parola kabul edilmez', () => {
    expect(isStrongEnough('1234567890')).toBe(false);
  });

  it('harf ve rakam içeren 10+ karakter kabul edilir', () => {
    expect(isStrongEnough('Parola1234')).toBe(true);
  });

  // Türkçe harfler de harf sayılmalı.
  it('Türkçe harfli parola kabul edilir', () => {
    expect(isStrongEnough('çiğdemğüş12')).toBe(true);
  });
});
