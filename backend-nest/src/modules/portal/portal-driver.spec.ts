// Portal kapalı durum eşleşmesi: büyük/küçük harf, Türkçe harfler ve sayısal durum aynı kurala göre eşleşir.
import { describe, expect, it } from 'vitest';
import { durumKapali, KAPALI_DURUMLAR } from './portal-driver.js';

describe('durumKapali', () => {
  it('Türkçe büyük harf ve noktalı İ eşleşir', () => {
    expect(durumKapali(['bitti'], 'BİTTİ')).toBe(true);
    expect(durumKapali(['kapandı'], 'KAPANDI')).toBe(true);
    expect(durumKapali(['KAPANDI'.toLowerCase()], 'Kapandı')).toBe(true);
    expect(durumKapali(['çözüldü'], 'COZULDU')).toBe(true);
  });

  it('varsayılan liste Türkçe yazılmış durumu tanır', () => {
    expect(durumKapali(KAPALI_DURUMLAR, 'Çözüldü')).toBe(true);
    expect(durumKapali(KAPALI_DURUMLAR, 'Closed')).toBe(true);
    expect(durumKapali(KAPALI_DURUMLAR, 'open')).toBe(false);
  });

  it('sayısal durum metin karşılığıyla eşleşir; boş durum kapalı sayılmaz', () => {
    expect(durumKapali(['7'], 7)).toBe(true);
    expect(durumKapali(['7'], 8)).toBe(false);
    expect(durumKapali(['closed'], undefined)).toBe(false);
    expect(durumKapali(['closed'], '  ')).toBe(false);
  });
});
