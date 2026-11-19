// phone.ts testleri. Kurallar frontend ile aynı olmalı
// (frontend/packages/api/src/mock/data/normalize.ts), örnekler oradan alındı.
import { describe, expect, it } from 'vitest';
import { formatPhone, maskPhone, normPhone, phoneLast4 } from './phone.js';

describe('normPhone', () => {
  it('aynı numaranın farklı yazımlarını tek biçime indirir', () => {
    const beklenen = '+905321234567';
    expect(normPhone('0532 123 45 67')).toBe(beklenen);
    expect(normPhone('5321234567')).toBe(beklenen);
    expect(normPhone('+90 532 123 45 67')).toBe(beklenen);
    expect(normPhone('905321234567')).toBe(beklenen);
    expect(normPhone('(0532) 123-45-67')).toBe(beklenen);
  });

  it('cep olmayan numarayı reddeder', () => {
    expect(normPhone('0212 123 45 67')).toBeNull(); // sabit hat
    expect(normPhone('532 123 45 6')).toBeNull(); // eksik hane
    expect(normPhone('05321234567 8')).toBeNull(); // fazla hane
    expect(normPhone('')).toBeNull();
    expect(normPhone('telefon yok')).toBeNull();
  });
});

describe('maskPhone', () => {
  it('yalnız son 4 haneyi gösterir', () => {
    expect(maskPhone('+905321234567')).toBe('•••• 4567');
  });

  it('numara yoksa null döner', () => {
    expect(maskPhone(null)).toBeNull();
  });
});

describe('phoneLast4', () => {
  it('phone_last4 kolonuna yazılacak değeri verir', () => {
    expect(phoneLast4('+905321234567')).toBe('4567');
  });
});

describe('formatPhone', () => {
  it('açık gösterimi okunur biçimde verir', () => {
    expect(formatPhone('+905321234567')).toBe('0532 123 45 67');
  });
});
