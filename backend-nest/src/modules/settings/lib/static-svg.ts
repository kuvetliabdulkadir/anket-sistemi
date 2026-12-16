import { SaxesParser } from 'saxes';

// Yalnız statik çizimler. Güvensiz içeriği sessizce kırpmak yerine dosyayı reddet.
const tags = new Set(('svg g defs title desc path rect circle ellipse line polyline polygon ' +
  'text tspan linearGradient radialGradient stop clipPath mask pattern symbol use').split(' '));
const attrs = new Set(('id class version viewBox preserveAspectRatio width height x y x1 y1 x2 y2 ' +
  'cx cy r rx ry fx fy dx dy d points transform opacity fill fill-rule fill-opacity stroke ' +
  'stroke-width stroke-linecap stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset ' +
  'stroke-opacity color clip-path clip-rule clipPathUnits mask maskUnits maskContentUnits ' +
  'gradientUnits gradientTransform spreadMethod offset stop-color stop-opacity patternUnits ' +
  'patternContentUnits patternTransform font-family font-size font-weight font-style text-anchor ' +
  'dominant-baseline letter-spacing display visibility vector-effect shape-rendering ' +
  'role aria-label aria-hidden aria-labelledby focusable xml:space').split(' '));
const local = /^#[a-zA-Z0-9_.:-]+$/;
const paint = /^url\(#[a-zA-Z0-9_.:-]+\)$/;
const styles = new Set(('fill fill-rule fill-opacity stroke stroke-width stroke-opacity stroke-linecap ' +
  'stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset color opacity stop-color ' +
  'stop-opacity font-family font-size font-weight text-anchor display visibility').split(' '));

function staticStyle(style: string): boolean {
  return style.split(';').every((item) => {
    if (!item.trim()) return true;
    const i = item.indexOf(':');
    if (i < 1 || !styles.has(item.slice(0, i).trim())) return false;
    const value = item.slice(i + 1).trim();
    return paint.test(value) || /^[a-zA-Z0-9#.,% +_-]+$/.test(value) ||
      /^(?:rgba?|hsla?)\([0-9.,% +_-]+\)$/.test(value);
  });
}

const reject = (): never => { throw new Error('Geçersiz SVG'); };

export function staticSvg(bytes: Buffer): boolean {
  try {
    const xml = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const parser = new SaxesParser({ xmlns: true });
    let depth = 0;
    let count = 0;
    parser.on('doctype', reject);
    parser.on('processinginstruction', reject);
    parser.on('xmldecl', ({ encoding, version }) => {
      if (version !== '1.0' || (encoding && encoding.toLowerCase() !== 'utf-8')) reject();
    });
    parser.on('opentag', ({ name, attributes }) => {
      if ((!depth && name !== 'svg') || !tags.has(name) || ++depth > 64 || ++count > 20000) reject();
      for (const attr of Object.values(attributes)) {
        const key = attr.name;
        const value = attr.value.trim();
        if (key === 'xmlns' && value === 'http://www.w3.org/2000/svg') continue;
        if (key === 'xmlns:xlink' && value === 'http://www.w3.org/1999/xlink') continue;
        if ((key === 'href' || key === 'xlink:href') && local.test(value)) continue;
        if (key === 'style' && staticStyle(value)) continue;
        if (!attrs.has(key)) reject();
        // CSS kaçışlarına, yorumlara ve dosya dışı boyama kaynaklarına izin verme.
        if (paint.test(value)) continue;
        if (/url\s*\(|\\|\/\*|@/i.test(value)) reject();
      }
    });
    parser.on('closetag', () => { depth--; });
    parser.write(xml).close();
    return count > 0 && depth === 0;
  } catch {
    return false;
  }
}
