import { describe, expect, it } from 'vitest';
import type { MailGonderim } from '../mail.types.js';
import {
  hataKodu,
  maskeliAdres,
  ortamSmtp,
  postaIzinListesi,
  PostaIzinListesiDriver,
  sifresizYasak,
  smtpAyarlari,
} from './mail-drivers.js';

describe('e-posta sürücü yardımcıları', () => {
  it('canlıda şifresiz SMTP yalnız aynı makinedeki aktarıcıya', () => {
    const eski = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'production';
      expect(sifresizYasak({ security: 'none', host: 'smtp.kurum.com' })).toBe(true);
      expect(sifresizYasak({ security: 'none', host: 'localhost' })).toBe(false);
      expect(sifresizYasak({ security: 'none', host: '127.0.0.1' })).toBe(false);
      expect(sifresizYasak({ security: 'starttls', host: 'smtp.kurum.com' })).toBe(false);
      process.env.NODE_ENV = 'test';
      expect(sifresizYasak({ security: 'none', host: 'smtp.kurum.com' })).toBe(false);
    } finally {
      process.env.NODE_ENV = eski;
    }
  });

  it('nodemailer hata kodları ekrandaki koda çevrilir', () => {
    expect(hataKodu({ code: 'EAUTH' })).toBe('AUTH_FAILED');
    expect(hataKodu({ code: 'ETIMEDOUT' })).toBe('CONNECTION_FAILED');
    const rcpt = { code: 'EENVELOPE', command: 'RCPT TO' };
    expect(hataKodu({ ...rcpt, response: '550 5.1.1 unknown recipient' })).toBe('INVALID_ADDRESS');
    expect(hataKodu({ ...rcpt, response: '550 5.7.1 relay denied' })).toBe('SEND_FAILED');
    expect(hataKodu({ ...rcpt, command: 'MAIL FROM', response: '550 5.1.1 sender' })).toBe('SEND_FAILED');
    expect(hataKodu({ code: 'EENVELOPE' })).toBe('SEND_FAILED');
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

  // .env yedeği (SMTP_*): panelde hesap yokken kullanılır
  it('.env yedeği: SMTP_HOST ya da SMTP_FROM yoksa null', () => {
    expect(ortamSmtp(() => undefined)).toBeNull();
    const yalnizSunucu = { SMTP_HOST: 'smtp.gmail.com' } as Record<
      string,
      string
    >;
    expect(ortamSmtp((k) => yalnizSunucu[k])).toBeNull();
  });

  it('.env yedeği: alanlar okunur, varsayılanlar 587 + starttls', () => {
    const e = {
      SMTP_HOST: ' smtp.gmail.com ',
      SMTP_USER: 'a@ornek.com',
      SMTP_PASS: 'gizli-parola',
      SMTP_FROM: 'a@ornek.com',
      SMTP_FROM_NAME: 'Anket',
    } as Record<string, string>;
    const o = ortamSmtp((k) => e[k]);
    expect(o?.ayar).toEqual({
      host: 'smtp.gmail.com',
      port: 587,
      security: 'starttls',
      username: 'a@ornek.com',
      from: 'a@ornek.com',
      fromName: 'Anket',
    });
    expect(o?.parola).toBe('gizli-parola');
    // Açık alanlarda parola yok (panele bunlar dönüyor)
    expect(JSON.stringify(o?.ayar)).not.toContain('gizli-parola');
  });
});
