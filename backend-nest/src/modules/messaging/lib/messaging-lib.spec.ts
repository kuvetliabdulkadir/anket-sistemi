// Mesajlaşma saf yardımcılarının birim testleri.
import { describe, expect, it } from 'vitest';
import { fillLink, inviteToken, tokenHash } from './invite-link.js';
import { bekleme, parcaSayisi, smsMetni, smsUzunlugu } from './sms-text.js';

const anahtar = Buffer.alloc(32, 7);

describe('davet tokenı', () => {
  it('aynı davet + sürüm her zaman aynı token; sürüm artınca değişir', () => {
    const a = inviteToken(anahtar, '42', 1);
    expect(inviteToken(anahtar, '42', 1)).toBe(a);
    expect(inviteToken(anahtar, '42', 2)).not.toBe(a);
    expect(inviteToken(anahtar, '43', 1)).not.toBe(a);
  });

  it('doldurma ucunun beklediği biçimde', () => {
    expect(inviteToken(anahtar, '1', 1)).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
  });

  it('başka anahtarla aynı token üretilemez', () => {
    expect(inviteToken(Buffer.alloc(32, 8), '42', 1)).not.toBe(
      inviteToken(anahtar, '42', 1),
    );
  });

  it('özet 32 bayt, link tabandaki eğik çizgiyi tekrarlamaz', () => {
    expect(tokenHash('x').length).toBe(32);
    expect(fillLink('http://a.test/f/', 'abc')).toBe('http://a.test/f/abc');
  });
});

describe('SMS metni', () => {
  it('yer tutucular dolar, tanınmayan olduğu gibi kalır', () => {
    const m = smsMetni('Merhaba {ad}, {anket_adi} {son_tarih} {link} {isim}', {
      ad: 'Ayşe',
      anketAdi: 'Bağlılık',
      sonTarih: new Date('2026-11-25T21:30:00Z'), // Türkiye saatiyle 26 Kasım 00:30
      link: 'L',
    });
    expect(m).toBe('Merhaba Ayşe, Bağlılık 26.11.2026 L {isim}');
  });

  it('parça sayısı: düz metin 160, Türkçe karakterli 70', () => {
    expect(parcaSayisi('a'.repeat(160))).toBe(1);
    expect(parcaSayisi('a'.repeat(161))).toBe(2);
    expect(parcaSayisi('ş'.repeat(70))).toBe(1);
    expect(parcaSayisi('ş'.repeat(71))).toBe(2);
  });

  it('parça sayısı: uzatma karakteri 2 sayılır, emoji UCS-2 ve 2 birim, boş metin 0 (5.6)', () => {
    expect(smsUzunlugu('a'.repeat(79) + '{}')).toEqual({
      chars: 83,
      unicode: false,
    });
    expect(parcaSayisi('a'.repeat(159) + '€')).toBe(2);
    expect(smsUzunlugu('Merhaba 🙂')).toEqual({ chars: 10, unicode: true });
    expect(parcaSayisi('a'.repeat(69) + '🙂')).toBe(2);
    expect(parcaSayisi('ters tırnak ` GSM değil').valueOf()).toBe(1);
    expect(smsUzunlugu('`').unicode).toBe(true);
    expect(parcaSayisi('')).toBe(0);
    expect(parcaSayisi('a'.repeat(153 * 3))).toBe(3);
    expect(parcaSayisi('a'.repeat(153 * 3 + 1))).toBe(4);
  });

  it('yeniden deneme aralığı büyür', () => {
    expect([1, 2, 3].map(bekleme)).toEqual([60_000, 300_000, 1_500_000]);
  });
});
