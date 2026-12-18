// Küçük XML ayrıştırıcı (Word/Excel iç dosyaları için): etiket ağacı + metin. Tarayıcıda ve Node'da çalışır.
// Yalnız okuma; DTD/işlem talimatı/yorum atlanır, varlıklar (&amp; &#10; …) çözülür.
export interface XmlNode {
  name: string; // önekli ad, ör. "w:p"
  attrs: Record<string, string>;
  children: XmlNode[];
  text: string; // yalnız doğrudan metin
}

const VARLIK: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export const cozVarlik = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, k: string) =>
    k[0] === '#'
      ? String.fromCodePoint(k[1] === 'x' || k[1] === 'X' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10))
      : VARLIK[k] ?? m);

export function parseXml(src: string): XmlNode {
  const kok: XmlNode = { name: '#root', attrs: {}, children: [], text: '' };
  const yigin: XmlNode[] = [kok];
  const re = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<[?!][\s\S]*?>|<\/([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    const ust = yigin[yigin.length - 1]!;
    if (m[1] !== undefined) ust.text += m[1];
    else if (m[2]) { if (yigin.length > 1) yigin.pop(); }
    else if (m[3]) {
      const attrs: Record<string, string> = {};
      for (const a of m[4]!.matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1]!] = cozVarlik(a[2] ?? a[3] ?? '');
      const dugum: XmlNode = { name: m[3], attrs, children: [], text: '' };
      ust.children.push(dugum);
      if (!m[5]) yigin.push(dugum);
    } else if (m[6]) ust.text += cozVarlik(m[6]);
  }
  return kok;
}

/** Ad eşleşmesi: önek verilmezse yalnız yerel ad karşılaştırılır ("sheet" = "x:sheet") */
const esit = (n: XmlNode, name: string) => n.name === name || (!name.includes(':') && n.name.endsWith(':' + name));

/** Ada göre tüm torunlar (derinlik öncelikli, belge sırası) */
export function all(n: XmlNode, name: string, out: XmlNode[] = []): XmlNode[] {
  for (const c of n.children) {
    if (esit(c, name)) out.push(c);
    all(c, name, out);
  }
  return out;
}

export const first = (n: XmlNode, name: string): XmlNode | undefined => all(n, name)[0];
export const kids = (n: XmlNode, name: string) => n.children.filter((c) => esit(c, name));
/** Düğümün içindeki tüm metin (verilen etiketlerdeki) */
export const textOf = (n: XmlNode, tag: string) => all(n, tag).map((t) => t.text).join('');
