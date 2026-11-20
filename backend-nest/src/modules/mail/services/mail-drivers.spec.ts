import { describe, expect, it } from 'vitest';
import type { MailGonderim } from '../mail.types.js';
import {
  hataKodu,
  maskeliAdres,
  postaIzinListesi,
  PostaIzinListesiDriver,
  smtpAyarlari,
} from './mail-drivers.js';

describe('e-posta sürücü yardımcıları', () => {
  it('nodemailer hata kodları ekrandaki koda çevrilir', () => {
    expect(hataKodu({ code: 'EAUTH' })).toBe('AUTH_FAILED');
    expect(hataKodu({ code: 'ETIMEDOUT' })).toBe('CONNECTION_FAILED');
    expect(hataKodu({ code: 'EENVELOPE' })).toBe('INVALID_ADDRESS');
    expect(hataKodu(new Error('x'))).toBe('SEND_FAILED');
  });

  it('günlükte adres maskeli', () => {
    expect(maskeliAdres('ayse.kaya@ornek.com')).toBe('a•••@ornek.com');
  });

  it('izin listesi: tam adres ya da @alan adı, büyük/küçük harf fark etmez', () => {
    const izinli = postaIzinListesi(' Ayse@Ornek.com , @ozbag.com.tr ');
    expect(izinli('ayse@ornek.com')).toBe(true);
    expect(izinli('can@OZBAG.com.tr')).toBe(true);
    expect(izinli('can@ornek.com')).toBe(false);
    expect(postaIzinListesi(undefined)('a@b.co')).toBe(false);
  });

  it('üretim dışında izinsiz adres sahte sürücüye gider', async () => {
    const giden: string[] = [];
    const surucu = (ad: string) => ({
      name: ad,
      send: async (m: MailGonderim) => {
        giden.push(`${ad}:${m.to}`);
        return { messageId: ad };
      },
    });
    const d = new PostaIzinListesiDriver(
      surucu('gercek'),
      surucu('sahte'),
      postaIzinListesi('@ozbag.com.tr'),
    );
    const m = { subject: 's', text: 't', html: 'h' };
    await d.send({ ...m, to: 'a@ozbag.com.tr' });
    await d.send({ ...m, to: 'b@baska.com' });
    expect(giden).toEqual(['gercek:a@ozbag.com.tr', 'sahte:b@baska.com']);
  });

  it('ayarlar güvenle okunur; bilinmeyen güvenlik türü starttls', () => {
    expect(
      smtpAyarlari({ host: 'h', port: '465', security: 'tls' }),
    ).toMatchObject({ host: 'h', port: 465, security: 'tls' });
    expect(smtpAyarlari({ security: 'garip' }).security).toBe('starttls');
  });
});
