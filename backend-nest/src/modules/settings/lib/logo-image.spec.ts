import { describe, expect, it } from 'vitest';
import { logoCoz } from './logo-image.js';

describe('logoCoz', () => {
  const svgUrl = (xml: string) => 'data:image/svg+xml;base64,' + Buffer.from(xml).toString('base64');
  it.each([
    '<svg onload="x"/>', '<svg><script/></svg>', '<svg><foreignObject/></svg>',
    '<svg><use href="https://example.invalid/"/></svg>', '<svg><animate/></svg>',
    '<svg><path fill="u&#114;l(https://example.invalid/)"/></svg>',
    '<!DOCTYPE svg><svg/>', '<?xml-stylesheet href="x"?><svg/>', '<svg>', '<html/>',
    '<svg><style>@import "x"</style></svg>', '<svg><path style="fill:url(x)"/></svg>',
  ])('statik olmayan veya bozuk logo reddedilir %s', (xml) => {
    expect(logoCoz(svgUrl(xml))).toBeNull();
  });

  it('yerel renk geçişi ve çizimler korunur', () => {
    const xml = '<svg><defs><linearGradient id="g"/></defs><path fill="url(#g)" style="stroke:#fff;opacity:0.5" d="M0 0"/></svg>';
    expect(logoCoz(svgUrl(xml))?.govde.toString()).toBe(xml);
  });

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
