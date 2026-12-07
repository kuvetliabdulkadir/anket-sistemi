// Tekrarlama bildirim metinleri: her atlama/duraklatma kodu anlaşılır bir Türkçe sebebe dönüşür.
import { describe, expect, it } from 'vitest';
import { atlamaPostasi, sebepMetni } from './recurrence-mail.js';

describe('sebepMetni', () => {
  it('bilinen kodlar', () => {
    expect(sebepMetni('AUDIENCE_BELOW_THRESHOLD')).toContain('eşiğinin altında');
    expect(sebepMetni('AUDIENCE_EMPTY')).toContain('kimse yoktu');
    expect(sebepMetni('VALIDATION:channel_off')).toContain('ayarı geçersiz');
    expect(sebepMetni('missed')).toContain('sunucu o sırada kapalıydı');
    expect(sebepMetni('permission')).toContain('yetkisi');
    expect(sebepMetni('survey')).toContain('anket');
  });

  it('bilinmeyen kod metinde görünür', () => {
    expect(sebepMetni('XYZ')).toBe('beklenmeyen sebep (XYZ)');
  });
});

describe('atlamaPostasi', () => {
  it('konu tanım adını, gövde sebebi ve bağlantıyı içerir', () => {
    const p = atlamaPostasi({ ad: 'Ayşe', tanim: 'Aylık nabız', no: 3, sebep: 'ulaşılabilir kimse yoktu', link: 'https://panel/x' });
    expect(p.subject).toContain('Aylık nabız');
    expect(JSON.stringify(p)).toContain('ulaşılabilir kimse yoktu');
    expect(JSON.stringify(p)).toContain('https://panel/x');
  });
});
