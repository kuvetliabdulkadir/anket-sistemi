// Excel (.xlsx) önizlemesi: her sayfa bir tablo. Hücreler Excel'deki biçimiyle yazılır (tarih, para, yüzde),
// birleştirilmiş hücreler, kalın yazı ve sütun genişlikleri korunur. Formül çalıştırılmaz; kayıtlı sonucu gösterilir.
import { bicimle, YERLESIK } from './numfmt';
import { readZip } from './zip';
import { all, first, kids, parseXml, textOf, type XmlNode } from './xml';

export interface Cell { v: string; b?: boolean; num?: boolean }
export interface Merge { r: number; c: number; rs: number; cs: number }
export interface SheetData { name: string; rows: Cell[][]; merges?: Merge[]; widths?: number[] }


/** "AB12" → 27 (0'dan) */
export function sutun(ref: string): number {
  let n = 0;
  for (const ch of ref.toUpperCase()) {
    if (ch < 'A' || ch > 'Z') break;
    n = n * 26 + (ch.charCodeAt(0) - 64);
  }
  return n - 1;
}
/** "B3" → { r: 2, c: 1 } */
const konum = (ref: string) => ({ r: Number(ref.replace(/^[A-Z]+/i, '')) - 1, c: sutun(ref) });

/** Workbook ilişki hedefi: "worksheets/sheet1.xml" ya da "/xl/worksheets/sheet1.xml" */
const yol = (hedef: string) => (hedef.startsWith('/') ? hedef.slice(1) : 'xl/' + hedef.replace(/^\.\//, ''));

/** styles.xml: hücre biçimi sırası → { biçim kodu, kalın } */
function stiller(st: XmlNode | undefined): { kod: string; b: boolean }[] {
  if (!st) return [];
  const ozel = new Map(all(st, 'numFmt').map((n) => [Number(n.attrs.numFmtId), n.attrs.formatCode ?? '']));
  const fontlar = kids(first(st, 'fonts') ?? st, 'font').map((f) => {
    const b = kids(f, 'b')[0];
    return !!b && !/^(0|false)$/i.test(b.attrs.val ?? '');
  });
  const xfs = first(st, 'cellXfs');
  return xfs ? kids(xfs, 'xf').map((x) => {
    const id = Number(x.attrs.numFmtId ?? 0);
    return { kod: ozel.get(id) ?? YERLESIK[id] ?? 'General', b: fontlar[Number(x.attrs.fontId ?? 0)] ?? false };
  }) : [];
}

export async function readXlsx(buf: ArrayBuffer): Promise<SheetData[]> {
  const zip = readZip(buf);
  const oku = async (ad: string) => {
    const f = zip.get(ad);
    return f ? parseXml(await f()) : undefined;
  };
  const kitap = await oku('xl/workbook.xml');
  const iliski = await oku('xl/_rels/workbook.xml.rels');
  if (!kitap || !iliski) throw new Error('XLSX');
  const date1904 = /^(1|true)$/i.test(first(kitap, 'workbookPr')?.attrs.date1904 ?? '');
  const hedefler = new Map(all(iliski, 'Relationship').map((r) => [r.attrs.Id, r.attrs.Target ?? '']));
  const ss = await oku('xl/sharedStrings.xml');
  // Ortak metinlerde okunuş (rPh) metni atlanır
  const ortak = ss ? kids(first(ss, 'sst') ?? ss, 'si').map((si) =>
    [...kids(si, 't'), ...kids(si, 'r').flatMap((r) => kids(r, 't'))].map((t) => t.text).join('')) : [];
  const stil = stiller(await oku('xl/styles.xml'));

  const sayfalar: SheetData[] = [];
  for (const s of all(kitap, 'sheet')) {
    if (s.attrs.state === 'hidden' || s.attrs.state === 'veryHidden') continue;
    const hedef = hedefler.get(s.attrs['r:id'] ?? '');
    const xml = hedef ? await oku(yol(hedef)) : undefined;
    if (!xml) continue;
    const rows: Cell[][] = [];
    for (const row of all(xml, 'row')) {
      const r = Number(row.attrs.r ?? rows.length + 1) - 1;
      const satir: Cell[] = [];
      kids(row, 'c').forEach((c, i) => {
        const k = c.attrs.r ? sutun(c.attrs.r) : i;
        const ham = kids(c, 'v')[0]?.text ?? '';
        const tur = c.attrs.t;
        const st = stil[Number(c.attrs.s ?? 0)];
        let v: string;
        let num = false;
        if (tur === 's') v = ortak[Number(ham)] ?? '';
        else if (tur === 'inlineStr') v = textOf(c, 't');
        else if (tur === 'b') v = ham === '1' ? 'DOĞRU' : 'YANLIŞ';
        else if (tur === 'str' || tur === 'e') v = ham;
        else if (ham !== '' && Number.isFinite(Number(ham))) { v = bicimle(Number(ham), st?.kod ?? 'General', date1904); num = true; }
        else v = ham;
        satir[k] = { v, b: st?.b || undefined, num: num || undefined };
      });
      rows[r] = Array.from(satir, (x) => x ?? { v: '' });
    }
    const merges = all(xml, 'mergeCell').flatMap((m) => {
      const [a, b] = (m.attrs.ref ?? '').split(':');
      if (!a || !b) return [];
      const p = konum(a), q = konum(b);
      return [{ r: p.r, c: p.c, rs: q.r - p.r + 1, cs: q.c - p.c + 1 }];
    });
    const widths: number[] = [];
    for (const col of all(xml, 'col')) {
      const w = Number(col.attrs.width);
      if (!w || col.attrs.hidden === '1') continue;
      for (let i = Number(col.attrs.min) - 1; i < Number(col.attrs.max); i++) widths[i] = w;
    }
    // Sondaki boş satırlar (yalnız biçim taşıyan) atılır: içerik kısalmaz, tarayıcı boşuna satır çizmez
    let son = rows.length;
    while (son > 0 && !(rows[son - 1] ?? []).some((c) => c.v !== '') && !merges.some((m) => m.r + m.rs >= son)) son--;
    sayfalar.push({ name: s.attrs.name ?? '', rows: Array.from(rows.slice(0, son), (x) => x ?? []), merges, widths });
  }
  if (!sayfalar.length) throw new Error('XLSX');
  return sayfalar;
}
