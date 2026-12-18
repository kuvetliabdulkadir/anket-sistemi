// Belge önizleme okuyucuları: ZIP (sıkıştırmalı/sıkıştırmasız), Word, Excel, CSV.
import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { readCsv } from './csv';
import { readDocx } from './docx';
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

describe('docx', () => {
  const doc = (body: string) => zip({
    'word/document.xml': `<?xml version="1.0"?><w:document xmlns:w="x"><w:body>${body}</w:body></w:document>`,
  });
  it('başlık, biçim, liste ve tablo', async () => {
    const { blocks, truncated } = await readDocx(doc(
      '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Rapor</w:t></w:r></w:p>' +
      '<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>kalın</w:t></w:r><w:r><w:rPr><w:i w:val="0"/></w:rPr><w:t xml:space="preserve"> düz</w:t></w:r></w:p>' +
      '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/></w:numPr></w:pPr><w:r><w:t>madde</w:t></w:r></w:p>' +
      '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>A1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>B1</w:t></w:r></w:p></w:tc></w:tr></w:tbl>',
    ));
    expect(truncated).toBe(false);
    expect(blocks).toEqual([
      { kind: 'p', level: 1, list: false, runs: [{ text: 'Rapor', b: false, i: false, u: false }] },
      { kind: 'p', level: 0, list: false, runs: [{ text: 'kalın', b: true, i: false, u: false }, { text: ' düz', b: false, i: false, u: false }] },
      { kind: 'p', level: 0, list: true, runs: [{ text: 'madde', b: false, i: false, u: false }] },
      { kind: 'table', rows: [['A1', 'B1']] },
    ]);
  });
  it('Word belgesi değilse hata', async () => {
    await expect(readDocx(zip({ 'a.txt': 'x' }))).rejects.toThrow();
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
    expect(sayfalar[0]!.rows).toEqual([['Ad', '', '42'], [], ['', 'Şube', 'iç', 'DOĞRU']]);
    expect(sayfalar[1]!.rows).toEqual([]);
  });
  it('sütun harfleri', () => {
    expect([sutun('A1'), sutun('Z9'), sutun('AA2'), sutun('ab10')]).toEqual([0, 25, 26, 27]);
  });
});

describe('csv', () => {
  const b = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;
  it('noktalı virgül, tırnak, satır sonları', () => {
    expect(readCsv(b('\uFEFFad;not\r\n"Ali; Veli";"çok ""iyi""\nsatır"\n')).rows)
      .toEqual([['ad', 'not'], ['Ali; Veli', 'çok "iyi"\nsatır']]);
  });
  it('virgül ayracı ve Windows-1254 (Türkçe Excel)', () => {
    expect(readCsv(b('a,b\n1,2')).rows).toEqual([['a', 'b'], ['1', '2']]);
    const cp1254 = new Uint8Array([0xde, 0x75, 0x62, 0x65, 0x3b, 0xfd]).buffer; // "Şube;ı"
    expect(readCsv(cp1254).rows).toEqual([['Şube', 'ı']]);
  });
});
