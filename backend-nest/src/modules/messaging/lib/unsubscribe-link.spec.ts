// Abonelikten çık bağlantısı.
import { describe, expect, it } from 'vitest';
import {
  abonelikKisi,
  abonelikLinki,
  abonelikToken,
} from './unsubscribe-link.js';

const anahtar = Buffer.alloc(32, 3);

describe('abonelik bağlantısı', () => {
  it('üretilen token kişiyi verir; adres doldurma tabanında', () => {
    const t = abonelikToken(anahtar, '42');
    expect(abonelikKisi(anahtar, t)).toBe('42');
    expect(abonelikLinki('https://a.com/f/', t)).toBe(
      `https://a.com/f/abonelik/${t}`,
    );
  });

  it('kişi kimliği değiştirilirse ya da başka anahtarla imzalıysa geçersiz', () => {
    const t = abonelikToken(anahtar, '42');
    expect(abonelikKisi(anahtar, t.replace(/^42/, '43'))).toBeNull();
    expect(abonelikKisi(Buffer.alloc(32, 4), t)).toBeNull();
    expect(abonelikKisi(anahtar, 'bozuk')).toBeNull();
  });
});
