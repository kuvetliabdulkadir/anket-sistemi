// Aksiyon e-postaları birim testleri (6.4).
import { describe, expect, it } from 'vitest';
import {
  aksiyonLinki,
  atamaPostasi,
  dogrulamaKoduPostasi,
  gecikmePostasi,
  paylasimLinki,
  postaSaatiMi,
} from './action-mail.js';

describe('aksiyon postaları', () => {
  it('atama: kim atadı, başlık, son tarih, bağlantı; HTML kaçırılır', () => {
    const p = atamaPostasi({
      ad: 'Ali',
      kurum: 'Özbağ',
      atayan: 'Ayşe <x>',
      baslik: 'Mola alanı',
      sonTarih: '2026-12-31',
      link: aksiyonLinki('http://panel/', '7'),
    });
    expect(p.subject).toBe('Özbağ: size yeni bir aksiyon atandı');
    expect(p.text).toContain('Son tarih: 31.12.2026');
    expect(p.text).toContain('http://panel/aksiyonlar/7');
    expect(p.html).toContain('Ayşe &lt;x&gt;');
    expect(p.html).not.toContain('<x>');
  });

  it('gecikme: tek ve çok iş, hepsi tek postada', () => {
    const is = (b: string) => ({
      baslik: b,
      sonTarih: '2026-11-01',
      link: 'l',
    });
    expect(
      gecikmePostasi({ ad: 'Ali', kurum: '', isler: [is('A')] }).subject,
    ).toBe('Anket Sistemi: gecikmiş aksiyon');
    const p = gecikmePostasi({
      ad: 'Ali',
      kurum: 'Özbağ',
      isler: [is('A'), is('B')],
    });
    expect(p.subject).toBe('Özbağ: 2 gecikmiş aksiyon');
    expect(p.text).toContain('- A (son tarih 01.11.2026)');
    expect(p.html.match(/<li>/g)).toHaveLength(2);
  });

  it('posta saati İstanbul 09:00 ve sonrası', () => {
    expect(postaSaatiMi(new Date('2026-11-20T05:59:00Z'))).toBe(false); // 08:59
    expect(postaSaatiMi(new Date('2026-11-20T06:00:00Z'))).toBe(true); // 09:00
  });

  it('paylaşım linki ve 6 haneli doğrulama kodu postası', () => {
    expect(paylasimLinki('https://anket.example.com/', 'tok_123')).toBe(
      'https://anket.example.com/a/tok_123',
    );
    const p = dogrulamaKoduPostasi({
      ad: 'Ali',
      kurum: 'Özbağ',
      baslik: 'Düşük puan <test>',
      kod: '482910',
    });
    expect(p.subject).toBe('Özbağ: aksiyon doğrulama kodunuz');
    expect(p.text).toContain('482910');
    expect(p.html).toContain('Düşük puan &lt;test&gt;');
  });
});
