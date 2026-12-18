// Belge önizleme okuyucuları: ZIP (sıkıştırmalı/sıkıştırmasız), Word, Excel, CSV.
import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { readCsv } from './csv';
import { bicimle, tarihMi } from './numfmt';
import { readXlsx, sutun } from './xlsx';
import { parseXml, textOf } from './xml';
import { readZip } from './zip';

/** Test için küçük ZIP: sıkıştırılmış (deflate) girdiler, CRC yazılmaz (okuyucu kullanmaz) */
function zip(files: Record<string, string>, store = false): ArrayBuffer {
  const yerel: Buffer[] = [];
  const merkez: Buffer[] = [];
  let ofset = 0;
  for (const [ad, icerik] of Object.entries(files)) {
    const ham = Buffer.from(icerik, 'utf8');
    const veri = store ? ham : deflateRawSync(ham);
    const n = Buffer.from(ad, 'utf8');
    const l = Buffer.alloc(30);
    l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(store ? 0 : 8, 8);
    l.writeUInt32LE(veri.length, 18); l.writeUInt32LE(ham.length, 22); l.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(store ? 0 : 8, 10);
    c.writeUInt32LE(veri.length, 20); c.writeUInt32LE(ham.length, 24); c.writeUInt16LE(n.length, 28);
    c.writeUInt32LE(ofset, 42);
    yerel.push(l, n, veri);
    merkez.push(c, n);
    ofset += 30 + n.length + veri.length;
  }
  const cd = Buffer.concat(merkez);
  const e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(merkez.length / 2, 8); e.writeUInt16LE(merkez.length / 2, 10);
  e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(ofset, 16);
  const b = Buffer.concat([...yerel, cd, e]);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer;
}

describe('zip + xml', () => {
  it('sıkıştırmalı ve sıkıştırmasız girdiler okunur', async () => {
    expect(await readZip(zip({ 'a.txt': 'Çalışma' }))!.get('a.txt')!()).toBe('Çalışma');
    expect(await readZip(zip({ 'a.txt': 'düz' }, true))!.get('a.txt')!()).toBe('düz');
    expect(() => readZip(new TextEncoder().encode('zip değil').buffer as ArrayBuffer)).toThrow();
  });
  it('varlıklar ve CDATA çözülür, önek yok sayılır', () => {
    const x = parseXml('<?xml version="1.0"?><x:a><x:t>A &amp; B &#304;</x:t><t><![CDATA[<c>]]></t></x:a>');
    expect(textOf(x, 't')).toBe('A & B İ<c>');
  });
});

describe('xlsx', () => {
  it('ortak metin, sayı, satır içi metin, boş hücre ve sayfa adları', async () => {
    const sayfalar = await readXlsx(zip({
      'xl/workbook.xml': '<workbook><sheets><sheet name="Özet" sheetId="1" r:id="rId1"/><sheet name="İkinci" sheetId="2" r:id="rId2"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="/xl/worksheets/s2.xml"/></Relationships>',
      'xl/sharedStrings.xml': '<sst><si><t>Ad</t></si><si><r><t>Şu</t></r><r><t>be</t></r></si></sst>',
      'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1"><v>42</v></c></row>' +
        '<row r="3"><c r="B3" t="s"><v>1</v></c><c r="C3" t="inlineStr"><is><t>iç</t></is></c><c r="D3" t="b"><v>1</v></c></row></sheetData></worksheet>',
      'xl/worksheets/s2.xml': '<worksheet><sheetData/></worksheet>',
    }));
    expect(sayfalar.map((s) => s.name)).toEqual(['Özet', 'İkinci']);
    expect(sayfalar[0]!.rows.map((r) => r.map((c) => c.v))).toEqual([['Ad', '', '42'], [], ['', 'Şube', 'iç', 'DOĞRU']]);
    expect(sayfalar[1]!.rows).toEqual([]);
  });
  it('sütun harfleri', () => {
    expect([sutun('A1'), sutun('Z9'), sutun('AA2'), sutun('ab10')]).toEqual([0, 25, 26, 27]);
  });
});

const metinler = (rows: { v: string }[][]) => rows.map((r) => r.map((c) => c.v));

describe('csv', () => {
  const b = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;
  it('noktalı virgül, tırnak, satır sonları', () => {
    expect(metinler(readCsv(b('\uFEFFad;not\r\n"Ali; Veli";"çok ""iyi""\nsatır"\n')).rows))
      .toEqual([['ad', 'not'], ['Ali; Veli', 'çok "iyi"\nsatır']]);
  });
  it('virgül ayracı ve Windows-1254 (Türkçe Excel)', () => {
    expect(metinler(readCsv(b('a,b\n1,2')).rows)).toEqual([['a', 'b'], ['1', '2']]);
    const cp1254 = new Uint8Array([0xde, 0x75, 0x62, 0x65, 0x3b, 0xfd]).buffer; // "Şube;ı"
    expect(metinler(readCsv(cp1254).rows)).toEqual([['Şube', 'ı']]);
  });
});

describe('sayı biçimleri', () => {
  it('tarih ve saat', () => {
    expect(bicimle(45658, 'dd.mm.yyyy')).toBe('01.01.2025');
    expect(bicimle(45658.75, 'dd.mm.yyyy hh:mm')).toBe('01.01.2025 18:00');
    expect(bicimle(45658, 'd mmmm yyyy dddd')).toBe('1 Ocak 2025 Çarşamba');
    expect(bicimle(45658, 'mmm-yy')).toBe('Oca-25');
    expect(bicimle(0.5, 'h:mm AM/PM')).toBe('12:00 ÖS');
    expect(bicimle(1.5, '[h]:mm:ss')).toBe('36:00:00');
    expect(bicimle(45658, '[$-41F]dd/mm/yyyy;@')).toBe('01/01/2025');
    expect(tarihMi('#,##0.00 "₺"')).toBe(false);
    expect(tarihMi('General')).toBe(false);
  });
  it('para, yüzde, ondalık, binlik', () => {
    expect(bicimle(1234.5, '#,##0.00 "₺"')).toBe('1.234,50 ₺');
    expect(bicimle(1234.5, '[$€-2] #,##0.00')).toBe('€ 1.234,50');
    expect(bicimle(-1234.5, '#,##0.00;[Red]-#,##0.00')).toBe('-1.234,50');
    expect(bicimle(-1234.5, '#,##0;(#,##0)')).toBe('(1.235)');
    expect(bicimle(-5, '#,##0')).toBe('-5');
    expect(bicimle(0.256, '0.0%')).toBe('25,6%');
    expect(bicimle(3.14159, '0.00')).toBe('3,14');
    expect(bicimle(7, '000')).toBe('007');
    expect(bicimle(1234567, '#,##0,"B"')).toBe('1.235B');
    expect(bicimle(0, '#,##0;-#,##0;"-"')).toBe('-');
    expect(bicimle(3.5, 'General')).toBe('3,5');
    expect(bicimle(12345, '0.00E+00')).toBe('1,23E+4');
  });
});

describe('xlsx biçim ve birleştirme', () => {
  it('stil, tarih, para, kalın, birleştirme, gizli sayfa', async () => {
    const sayfalar = await readXlsx(zip({
      'xl/workbook.xml': '<workbook><sheets><sheet name="A" r:id="rId1"/><sheet name="Gizli" state="hidden" r:id="rId2"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>',
      'xl/styles.xml': '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="#,##0.00\\ &quot;₺&quot;"/></numFmts>' +
        '<fonts><font/><font><b/></font></fonts>' +
        '<cellXfs><xf numFmtId="0" fontId="0"/><xf numFmtId="14" fontId="0"/><xf numFmtId="164" fontId="1"/></cellXfs></styleSheet>',
      'xl/worksheets/sheet1.xml': '<worksheet><cols><col min="1" max="2" width="20"/></cols><sheetData>' +
        '<row r="1"><c r="A1" s="1"><v>45658</v></c><c r="B1" s="2"><v>1500</v></c></row>' +
        '<row r="2"><c r="A2" t="str"><f>A1</f><v>formül</v></c></row></sheetData>' +
        '<mergeCells><mergeCell ref="A2:B3"/></mergeCells></worksheet>',
      'xl/worksheets/sheet2.xml': '<worksheet><sheetData/></worksheet>',
    }));
    expect(sayfalar.map((s) => s.name)).toEqual(['A']);
    const s = sayfalar[0]!;
    expect(s.rows[0]).toEqual([{ v: '01.01.2025', num: true }, { v: '1.500,00 ₺', b: true, num: true }]);
    expect(s.rows[1]![0]!.v).toBe('formül');
    expect(s.merges).toEqual([{ r: 1, c: 0, rs: 2, cs: 2 }]);
    expect(s.widths).toEqual([20, 20]);
  });
});

describe('xlsx sınır yok', () => {
  it('600 satır ve 60 sütun eksiksiz; sondaki boş biçim satırı atılır', async () => {
    const hucreler = Array.from({ length: 60 }, (_, k) => `<c r="${String.fromCharCode(65 + Math.floor(k / 26) - 1 || 0)}${k >= 26 ? String.fromCharCode(65 + (k % 26)) : ''}1"><v>${k}</v></c>`);
    const satirlar = Array.from({ length: 600 }, (_, i) => `<row r="${i + 1}"><c r="A${i + 1}"><v>${i}</v></c></row>`).join('');
    const [s] = await readXlsx(zip({
      'xl/workbook.xml': '<workbook><sheets><sheet name="A" r:id="rId1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${satirlar}<row r="700">${hucreler.join('')}</row><row r="1048576"/></sheetData></worksheet>`,
    }));
    expect(s!.rows.length).toBe(700);
    expect(s!.rows[699]!.length).toBe(60);
    expect(s!.rows[599]![0]!.v).toBe('599');
  });
});
