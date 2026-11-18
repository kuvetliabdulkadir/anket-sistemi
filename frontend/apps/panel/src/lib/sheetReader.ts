// Excel (.xlsx) ve CSV okuyucu (dış kütüphane yok). Hücreler METİN olarak okunur: sicil ve telefonun baştaki sıfırı korunur.
//   - XLSX: zip tarayıcının DecompressionStream'i ile açılır; sayfalar, paylaşılan metinler, satır içi metin okunur
//   - CSV: karakter kodlaması (UTF-8 / Windows-1254) ve ayraç (; , sekme) otomatik bulunur; kodlama elle değiştirilebilir
//   - Eski .xls (ikili biçim) okunamaz: kullanıcıdan .xlsx veya CSV olarak kaydetmesi istenir
// Gerçek sürümde dosya sunucuda da okunur (tasarım 7.6.2); tanıtımda eşleme ve önizleme için tarayıcıda okunur.

export interface SheetData {
  name: string;
  rows: string[][];
}

export type CsvEncoding = 'utf-8' | 'windows-1254';

export class SheetError extends Error {
  constructor(public code: 'unreadable' | 'xls' | 'empty' | 'tooBig') {
    super(code);
  }
}

export const MAX_BYTES = 10 * 1024 * 1024;
// Sunucuyla aynı sınır (backend imports/dto/import.dto.ts MAX_ROWS). 18 Kasım'a kadar 20.000'di:
// 5.001–20.000 satırlık dosya sunucuda sebepsiz bir hatayla reddediliyordu.
export const MAX_ROWS = 5000;

/* ---------- CSV ---------- */

function detectDelimiter(text: string): string {
  const lines = text.split(/\r?\n/).slice(0, 10).join('\n');
  const score = (d: string) => lines.split('\n').map((l) => l.split(d).length - 1).filter((n) => n > 0).length * 100 + (lines.split(d).length - 1);
  return [';', ',', '\t'].sort((a, b) => score(b) - score(a))[0];
}

export function parseCsv(text: string): string[][] {
  const d = detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === d) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

export function decodeCsv(buf: ArrayBuffer, enc?: CsvEncoding): { text: string; encoding: CsvEncoding } {
  const bytes = new Uint8Array(buf);
  const body = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? bytes.subarray(3) : bytes;
  if (enc) return { text: new TextDecoder(enc).decode(body), encoding: enc };
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(body), encoding: 'utf-8' };
  } catch {
    return { text: new TextDecoder('windows-1254').decode(body), encoding: 'windows-1254' };
  }
}

/* ---------- XLSX ---------- */

async function unzip(buf: ArrayBuffer): Promise<Map<string, string>> {
  const v = new DataView(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i -= 1) {
    if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new SheetError('unreadable');
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const out = new Map<string, string>();
  const dec = new TextDecoder();
  for (let n = 0; n < count; n += 1) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new SheetError('unreadable');
    const method = v.getUint16(p + 10, true);
    const size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true);
    const extra = v.getUint16(p + 30, true);
    const comment = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(buf, p + 46, nameLen));
    p += 46 + nameLen + extra + comment;
    if (!/\.(xml|rels)$/.test(name)) continue;
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const data = new Uint8Array(buf, start, size);
    if (method === 0) out.set(name, dec.decode(data));
    else if (method === 8) out.set(name, await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text());
    else throw new SheetError('unreadable');
  }
  return out;
}

const xml = (s: string) => new DOMParser().parseFromString(s, 'application/xml');
const colIndex = (ref: string) => [...ref.replace(/\d+/g, '')].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

/** Excel'in bilimsel gösterimi ("5.32E+9") ve ondalık sıfırları metne çevrilir */
const numText = (s: string) => (/e[+-]?\d+$/i.test(s) && Number.isFinite(Number(s)) ? BigInt(Math.round(Number(s))).toString() : s);

async function readXlsx(buf: ArrayBuffer): Promise<SheetData[]> {
  const files = await unzip(buf);
  const wb = files.get('xl/workbook.xml');
  if (!wb) throw new SheetError('unreadable');
  const rels = xml(files.get('xl/_rels/workbook.xml.rels') ?? '<r/>');
  const target = (rid: string) => [...rels.getElementsByTagName('Relationship')].find((r) => r.getAttribute('Id') === rid)?.getAttribute('Target') ?? '';
  const shared = [...xml(files.get('xl/sharedStrings.xml') ?? '<s/>').getElementsByTagName('si')].map((si) => [...si.getElementsByTagName('t')].map((t) => t.textContent ?? '').join(''));
  return [...xml(wb).getElementsByTagName('sheet')].map((sh) => {
    const rid = sh.getAttribute('r:id') ?? sh.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ?? '';
    const path = target(rid).replace(/^\/?(xl\/)?/, 'xl/');
    const doc = xml(files.get(path) ?? '<w/>');
    const rows: string[][] = [];
    [...doc.getElementsByTagName('row')].forEach((r) => {
      const ri = Number(r.getAttribute('r') ?? rows.length + 1) - 1;
      const cells: string[] = [];
      [...r.getElementsByTagName('c')].forEach((c, ci) => {
        const t = c.getAttribute('t');
        const v = c.getElementsByTagName('v')[0]?.textContent ?? '';
        const text = t === 's' ? shared[Number(v)] ?? '' : t === 'inlineStr' ? [...c.getElementsByTagName('t')].map((x) => x.textContent).join('') : t === 'b' ? (v === '1' ? 'DOĞRU' : 'YANLIŞ') : numText(v);
        cells[c.getAttribute('r') ? colIndex(c.getAttribute('r')!) : ci] = text;
      });
      rows[ri] = Array.from(cells, (x) => x ?? '');
    });
    return { name: sh.getAttribute('name') ?? '', rows: Array.from(rows, (x) => x ?? []) };
  });
}

/* ---------- Giriş ---------- */

export async function readSheetFile(file: File, enc?: CsvEncoding): Promise<{ sheets: SheetData[]; encoding: CsvEncoding | null }> {
  if (file.size > MAX_BYTES) throw new SheetError('tooBig');
  const buf = await file.arrayBuffer();
  const head = new Uint8Array(buf.slice(0, 8));
  // Eski Excel (OLE) imzası: D0 CF 11 E0
  if (head[0] === 0xd0 && head[1] === 0xcf && head[2] === 0x11 && head[3] === 0xe0) throw new SheetError('xls');
  let sheets: SheetData[];
  let encoding: CsvEncoding | null = null;
  if (head[0] === 0x50 && head[1] === 0x4b) sheets = await readXlsx(buf);
  else if (/\.(csv|txt)$/i.test(file.name)) {
    const d = decodeCsv(buf, enc);
    encoding = d.encoding;
    sheets = [{ name: file.name, rows: parseCsv(d.text) }];
  } else throw new SheetError('unreadable');
  sheets = sheets.map((s) => ({ ...s, rows: s.rows.map((r) => r.map((c) => c.trim())) }));
  if (!sheets.some((s) => s.rows.some((r) => r.some(Boolean)))) throw new SheetError('empty');
  if (sheets.some((s) => s.rows.length > MAX_ROWS + 50)) throw new SheetError('tooBig');
  return { sheets, encoding };
}

/** İçerik özeti (aynı dosya ikinci kez yüklenince uyarı için) */
export async function hashOf(file: File): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

/** Başlık satırını bulur: üstteki logo/başlık/boş satırları atlar (ilk 15 satırda en çok dolu hücreli ilk satır) */
export function guessHeaderRow(rows: string[][]): number {
  const filled = rows.slice(0, 15).map((r) => r.filter(Boolean).length);
  const max = Math.max(...filled, 0);
  const i = filled.findIndex((n) => n >= Math.max(2, Math.ceil(max * 0.7)));
  return i < 0 ? 0 : i;
}
