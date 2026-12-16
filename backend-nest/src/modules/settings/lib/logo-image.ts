// Kurum logosu: Ayarlar → Genel'de data: URL olarak saklanır (sys.settings 'general.logo').
// Yalnız PNG ve SVG kabul edilir; biçim hem kaydederken (DTO) hem sunarken burada denetlenir.

import { staticSvg } from './static-svg.js';

export const LOGO_EN_UZUN = 2_800_000;
const LOGO_DESENI = /^data:image\/(png|svg\+xml);base64,[A-Za-z0-9+/]+={0,2}$/;

export interface LogoResmi {
  tur: 'image/png' | 'image/svg+xml';
  govde: Buffer;
}

/** data: URL'yi resme çevirir; biçim tutmuyorsa null. */
export function logoCoz(deger: unknown): LogoResmi | null {
  if (typeof deger !== 'string' || deger.length > LOGO_EN_UZUN) return null;
  const m = LOGO_DESENI.exec(deger);
  if (!m) return null;
  const govde = Buffer.from(deger.slice(deger.indexOf(',') + 1), 'base64');
  if (govde.length === 0) return null;
  if (m[1] === 'svg+xml' && !staticSvg(govde)) return null;
  return { tur: m[1] === 'png' ? 'image/png' : 'image/svg+xml', govde };
}
