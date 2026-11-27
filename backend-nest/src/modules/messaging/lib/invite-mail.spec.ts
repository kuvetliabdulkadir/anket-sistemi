// Anket davet postası metni.
import { describe, expect, it } from 'vitest';
import { davetPostasi } from './invite-mail.js';

const g = {
  tur: 'invite' as const,
  ad: 'Ayşe',
  anketAdi: 'Bağlılık',
  kurum: 'Özbağ',
  link: 'https://anket.ornek.com/f/abc',
  sonTarih: null,
};

describe('davetPostasi', () => {
  it('konu kurum + anket; metinde ad ve bağlantı; HTML düğme', () => {
    const p = davetPostasi(g);
    expect(p.subject).toBe('Özbağ: Bağlılık');
    expect(p.text).toContain('Merhaba Ayşe,');
    expect(p.text).toContain(g.link);
    expect(p.html).toContain(`href="${g.link}"`);
    expect(p.html).toContain('Anketi aç');
  });

  it('hatırlatmada konu "Hatırlatma:" ile başlar; son gün yazılır', () => {
    const p = davetPostasi({
      ...g,
      tur: 'reminder',
      sonTarih: new Date('2026-12-05T15:00:00Z'),
    });
    expect(p.subject).toBe('Hatırlatma: Özbağ: Bağlılık');
    expect(p.text).toMatch(/Son gün: /);
  });

  it('değerler HTML’de kaçırılır; http(s) olmayan bağlantı düğme olmaz', () => {
    const p = davetPostasi({
      ...g,
      ad: '<b>x</b>',
      link: 'javascript:alert(1)',
    });
    expect(p.html).not.toContain('<b>x</b>');
    expect(p.html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(p.html).not.toContain('href="javascript');
  });

  it('abonelik bağlantısı metnin ve HTML’in sonunda', () => {
    const p = davetPostasi({ ...g, abonelik: 'https://a.com/f/abonelik/1.x' });
    expect(
      p.text.endsWith('almak istemiyorsanız: https://a.com/f/abonelik/1.x'),
    ).toBe(true);
    expect(p.html).toContain('href="https://a.com/f/abonelik/1.x"');
  });

  it('şablonlu posta: yer tutucular dolar, konuya bağlantı konmaz, HTML kaçırılır', () => {
    const p = davetPostasi({
      ...g,
      sablon: {
        subject: '{anket_adi} {link}',
        body: 'Sayın {ad} <x>,\n\nBağlantı: {link}',
      },
    });
    expect(p.subject).toBe('Bağlılık');
    expect(p.text).toBe(
      'Sayın Ayşe <x>,\n\nBağlantı: https://anket.ornek.com/f/abc',
    );
    expect(p.html).toContain('&lt;x&gt;');
    expect(p.html).toContain('Anketi aç');
  });

  it('şablonda bağlantı yoksa metnin sonuna eklenir', () => {
    const p = davetPostasi({
      ...g,
      sablon: { subject: 'Konu', body: 'Merhaba {ad}' },
    });
    expect(p.text).toBe('Merhaba Ayşe\n\nhttps://anket.ornek.com/f/abc');
  });

  it('kurum adı yoksa varsayılan', () => {
    expect(davetPostasi({ ...g, kurum: ' ' }).subject).toBe(
      'Anket Sistemi: Bağlılık',
    );
  });
});
