import { describe, expect, it } from 'vitest';
import { logoCoz } from './logo-image.js';

describe('logoCoz', () => {
  it('PNG ve SVG data: URL çözülür', () => {
    const png = logoCoz('data:image/png;base64,' + Buffer.from('png').toString('base64'));
    expect(png).toEqual({ tur: 'image/png', govde: Buffer.from('png') });
    const svg = logoCoz('data:image/svg+xml;base64,' + Buffer.from('<svg/>').toString('base64'));
    expect(svg?.tur).toBe('image/svg+xml');
    expect(svg?.govde.toString()).toBe('<svg/>');
  });

  it('başka tür, base64 olmayan ya da boş değer reddedilir', () => {
    expect(logoCoz('data:text/html;base64,PGI+')).toBeNull();
    expect(logoCoz('data:image/svg+xml,<svg onload=alert(1)>')).toBeNull();
    expect(logoCoz('data:image/png;base64,')).toBeNull();
    expect(logoCoz('https://ornek.com/logo.png')).toBeNull();
    expect(logoCoz(null)).toBeNull();
  });
});
