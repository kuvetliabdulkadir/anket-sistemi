// Excel (.xlsx) önizlemesi: her sayfa bir tablo; hücrelerdeki değerler gösterilir (formül çalıştırılmaz).
// Tarihler Excel'in sayı biçiminde görünebilir. Büyük sayfalar ilk satır/sütunlarla sınırlanır.
import { readZip } from './zip';
import { all, first, kids, parseXml, textOf } from './xml';

export interface SheetData { name: string; rows: string[][]; truncated: boolean }

export const SATIR_SINIRI = 500;
export const SUTUN_SINIRI = 50;

/** "AB12" → 27 (0'dan) */
export function sutun(ref: string): number {
  let n = 0;
  for (const ch of ref.toUpperCase()) {
    if (ch < 'A' || ch > 'Z') break;
    n = n * 26 + (ch.charCodeAt(0) - 64);
  }
  return n - 1;
}

/** Workbook ilişki hedefi: "worksheets/sheet1.xml" ya da "/xl/worksheets/sheet1.xml" */
const yol = (hedef: string) => (hedef.startsWith('/') ? hedef.slice(1) : 'xl/' + hedef.replace(/^\.\//, ''));

export async function readXlsx(buf: ArrayBuffer): Promise<SheetData[]> {
  const zip = readZip(buf);
  const oku = async (ad: string) => {
    const f = zip.get(ad);
    return f ? parseXml(await f()) : undefined;
  };
  const kitap = await oku('xl/workbook.xml');
  const iliski = await oku('xl/_rels/workbook.xml.rels');
  if (!kitap || !iliski) throw new Error('XLSX');
  const hedefler = new Map(all(iliski, 'Relationship').map((r) => [r.attrs.Id, r.attrs.Target ?? '']));
  const ss = await oku('xl/sharedStrings.xml');
  const ortak = ss ? kids(first(ss, 'sst') ?? ss, 'si').map((si) => textOf(si, 't')) : [];

  const sayfalar: SheetData[] = [];
  for (const s of all(kitap, 'sheet')) {
    const hedef = hedefler.get(s.attrs['r:id'] ?? '');
    const xml = hedef ? await oku(yol(hedef)) : undefined;
    if (!xml) continue;
    const rows: string[][] = [];
    let truncated = false;
    for (const row of all(xml, 'row')) {
      const r = Number(row.attrs.r ?? rows.length + 1) - 1;
      if (r >= SATIR_SINIRI) { truncated = true; break; }
      const satir: string[] = [];
      kids(row, 'c').forEach((c, i) => {
        const k = c.attrs.r ? sutun(c.attrs.r) : i;
        if (k >= SUTUN_SINIRI) { truncated = true; return; }
        const v = kids(c, 'v')[0]?.text ?? '';
        const tur = c.attrs.t;
        satir[k] = tur === 's' ? ortak[Number(v)] ?? ''
          : tur === 'inlineStr' ? textOf(c, 't')
          : tur === 'b' ? (v === '1' ? 'DOĞRU' : 'YANLIŞ')
          : v;
      });
      rows[r] = Array.from(satir, (x) => x ?? '');
    }
    sayfalar.push({ name: s.attrs.name ?? '', rows: Array.from(rows, (x) => x ?? []), truncated });
  }
  if (!sayfalar.length) throw new Error('XLSX');
  return sayfalar;
}
