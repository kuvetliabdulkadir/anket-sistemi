// Benzer bayi önerisi birim testleri.
import { describe, expect, it } from 'vitest';
import { bayiCekirdek, bayiOnerisi } from './dealer-match.js';

const BAYILER = [
  { id: '1', name: 'Kadıköy Mağazası', code: 'MGZ-01' },
  { id: '2', name: 'Beşiktaş Mağazası', code: 'MGZ-02' },
  { id: '3', name: 'Kızılay Mağazası', code: 'MGZ-03' },
];

describe('bayi önerisi', () => {
  it('çekirdek: Türkçe harf, noktalama ve genel sözcükler atılır', () => {
    expect(bayiCekirdek('KADIKÖY MĞZ.')).toBe('kadikoy');
    expect(bayiCekirdek('Kadıköy Mağazası')).toBe('kadikoy');
    expect(bayiCekirdek('Kadikoy Magaza')).toBe('kadikoy');
  });
  it('yazım farkı olan adı önerir', () => {
    expect(bayiOnerisi('Kadikoy Magaza', BAYILER)?.id).toBe('1');
    expect(bayiOnerisi('besiktas', BAYILER)?.id).toBe('2');
    expect(bayiOnerisi('Kızılayy Mağazası', BAYILER)?.id).toBe('3');
  });
  it('içeren ad güçlü aday sayılır', () => {
    expect(bayiOnerisi('Kadıköy Merkez Mağaza', BAYILER)?.id).toBe('1');
  });
  it('benzemeyen ad için öneri yok', () => {
    expect(bayiOnerisi('Bornova Bayi', BAYILER)).toBeNull();
    expect(bayiOnerisi('Mağaza', BAYILER)).toBeNull();
    expect(bayiOnerisi('', BAYILER)).toBeNull();
  });
});
