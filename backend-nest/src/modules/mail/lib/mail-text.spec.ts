import { describe, expect, it } from 'vitest';
import { parolaPostasi, testPostasi } from './mail-text.js';

const SIMDI = new Date('2026-11-20T10:00:00Z');
const SON = new Date('2026-11-21T10:00:00Z');

describe('parola e-postası', () => {
  it('davet: konu kurum adıyla, bağlantı ve süre metinde', () => {
    const p = parolaPostasi(
      'invite',
      { ad: 'Ayşe', kurum: 'Özbağ', link: 'https://p/x?t=1', son: SON },
      SIMDI,
    );
    expect(p.subject).toBe("Özbağ: Anket Sistemi'ne davet edildiniz");
    expect(p.text).toContain('Merhaba Ayşe');
    expect(p.text).toContain('https://p/x?t=1');
    expect(p.text).toContain('24 saat');
    expect(p.html).toContain('href="https://p/x?t=1"');
  });

  it('sıfırlama: istemediyse yok sayması söylenir; kurum yoksa varsayılan ad', () => {
    const p = parolaPostasi(
      'reset',
      { ad: 'Can', kurum: '', link: 'L', son: SON },
      SIMDI,
    );
    expect(p.subject).toBe('Anket Sistemi: parola sıfırlama');
    expect(p.text).toContain('yok sayın');
  });

  it('HTML kaçırılır (ad ve bağlantı)', () => {
    const p = parolaPostasi(
      'invite',
      { ad: '<b>x</b>', kurum: 'K', link: 'https://p/?a=1&b="2"', son: SON },
      SIMDI,
    );
    expect(p.html).not.toContain('<b>x</b>');
    expect(p.html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(p.html).toContain('href="https://p/?a=1&amp;b=&quot;2&quot;"');
  });

  it('deneme postası kurum adıyla', () => {
    expect(testPostasi('Özbağ').subject).toBe('Özbağ: deneme e-postası');
  });
});
