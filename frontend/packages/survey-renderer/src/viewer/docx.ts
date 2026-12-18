// Word (.docx) önizlemesi: paragraflar, başlıklar, kalın/italik/altı çizili, madde işaretleri ve tablolar.
// Birebir Word görünümü değildir; metin ve yapı gösterilir. HTML üretilmez, React ile çizilir (betik çalışamaz).
import { readZip } from './zip';
import { all, first, kids, parseXml, type XmlNode } from './xml';

export interface Run { text: string; b?: boolean; i?: boolean; u?: boolean }
export type DocBlock =
  | { kind: 'p'; level: number; list: boolean; runs: Run[] } // level: 0 metin, 1-3 başlık
  | { kind: 'table'; rows: string[][] };

const SINIR = 3000; // en çok blok

/** w:b gibi biçim işaretleri: öğe varsa ve w:val "false/0" değilse açık */
const acik = (rPr: XmlNode | undefined, ad: string) => {
  const e = rPr && kids(rPr, ad)[0];
  if (!e) return false;
  const v = e.attrs['w:val'];
  return v === undefined || !/^(false|0|none)$/i.test(v);
};

function runMetni(r: XmlNode): string {
  let s = '';
  for (const c of r.children) {
    if (c.name === 'w:t') s += c.text;
    else if (c.name === 'w:tab') s += '\t';
    else if (c.name === 'w:br' || c.name === 'w:cr') s += '\n';
  }
  return s;
}

function paragraf(p: XmlNode): DocBlock {
  const stil = first(p, 'w:pStyle')?.attrs['w:val'] ?? '';
  const m = /^(?:heading|başlık|baslik)\s?(\d)/i.exec(stil);
  const level = /^title$/i.test(stil) ? 1 : m ? Math.min(3, Number(m[1])) : 0;
  const runs: Run[] = [];
  for (const r of all(p, 'w:r')) {
    const text = runMetni(r);
    if (!text) continue;
    const rPr = kids(r, 'w:rPr')[0];
    runs.push({ text, b: acik(rPr, 'w:b'), i: acik(rPr, 'w:i'), u: acik(rPr, 'w:u') });
  }
  return { kind: 'p', level, list: !!first(p, 'w:numPr'), runs };
}

const hucreMetni = (tc: XmlNode) =>
  kids(tc, 'w:p').map((p) => all(p, 'w:r').map(runMetni).join('')).join('\n');

export async function readDocx(buf: ArrayBuffer): Promise<{ blocks: DocBlock[]; truncated: boolean }> {
  const dosya = readZip(buf).get('word/document.xml');
  if (!dosya) throw new Error('DOCX');
  const body = first(parseXml(await dosya()), 'w:body');
  if (!body) throw new Error('DOCX');
  const blocks: DocBlock[] = [];
  for (const c of body.children) {
    if (blocks.length >= SINIR) return { blocks, truncated: true };
    if (c.name === 'w:p') blocks.push(paragraf(c));
    else if (c.name === 'w:tbl') {
      blocks.push({ kind: 'table', rows: kids(c, 'w:tr').map((tr) => kids(tr, 'w:tc').map(hucreMetni)) });
    }
  }
  return { blocks, truncated: false };
}
