// Özel olay türü eşleştirme birim testleri.
import { describe, expect, it } from 'vitest';
import { hazirTurKodu, turAnahtari, yeniTurKodu } from './event-types.js';

describe('tür adı eşleştirme', () => {
  it('büyük/küçük harf, boşluk ve Türkçe İ/ı duyarsız', () => {
    expect(turAnahtari('  Garanti   KAPSAMINDA ')).toBe('garanti kapsaminda');
    expect(turAnahtari('IŞIK Servisi')).toBe(turAnahtari('işik  servisi'));
    expect(turAnahtari('İade')).toBe(turAnahtari('iade'));
    expect(turAnahtari('IADE')).toBe(turAnahtari('ıade'));
  });
  it('hazır tür etiketi fold ile eşleşir', () => {
    expect(hazirTurKodu('satış tamamlandı')).toBe('sale_completed');
    expect(hazirTurKodu('SATIS  TAMAMLANDI')).toBe('sale_completed');
    expect(hazirTurKodu('Sipariş Teslim Edildi')).toBe('order_delivered');
    expect(hazirTurKodu('Garanti')).toBeNull();
    expect(hazirTurKodu('  ')).toBeNull();
  });
  it('yeni kod c_ + 10 hane', () => {
    expect(yeniTurKodu()).toMatch(/^c_[0-9a-f]{10}$/);
  });
});
