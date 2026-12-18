// Belge denetimi: tür içerikten tanınır, makro/gömülü kod/şifre reddedilir, CSV formülü etkisizleşir.
import { deflateRawSync, deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { cleanDocument, csvTemizle, dosyaAdi } from './document.js';

/** Testlik küçük ZIP (deflate) üretici */
function zip(files: Record<string, string>, opts: { encrypted?: boolean } = {}): Buffer {
  const yereller: Buffer[] = [];
  const merkez: Buffer[] = [];
  let ofset = 0;
  for (const [ad, icerik] of Object.entries(files)) {
    const adB = Buffer.from(ad);
    const veri = deflateRawSync(Buffer.from(icerik));
    const yerel = Buffer.alloc(30);
    yerel.writeUInt32LE(0x04034b50, 0);
    yerel.writeUInt16LE(opts.encrypted ? 1 : 0, 6);
    yerel.writeUInt16LE(8, 8);
    yerel.writeUInt32LE(veri.length, 18);
    yerel.writeUInt32LE(Buffer.byteLength(icerik), 22);
    yerel.writeUInt16LE(adB.length, 26);
    const m = Buffer.alloc(46);
    m.writeUInt32LE(0x02014b50, 0);
    m.writeUInt16LE(opts.encrypted ? 1 : 0, 8);
    m.writeUInt16LE(8, 10);
    m.writeUInt32LE(veri.length, 20);
    m.writeUInt32LE(Buffer.byteLength(icerik), 24);
    m.writeUInt16LE(adB.length, 28);
    m.writeUInt32LE(ofset, 42);
    yereller.push(yerel, adB, veri);
    merkez.push(m, adB);
    ofset += 30 + adB.length + veri.length;
  }
  const md = Buffer.concat(merkez);
  const son = Buffer.alloc(22);
  son.writeUInt32LE(0x06054b50, 0);
  son.writeUInt16LE(Object.keys(files).length, 8);
  son.writeUInt16LE(Object.keys(files).length, 10);
  son.writeUInt32LE(md.length, 12);
  son.writeUInt32LE(ofset, 16);
  return Buffer.concat([...yereller, md, son]);
}

const TIPLER = '<Types><Default Extension="xml" ContentType="application/xml"/></Types>';
const docx = (ek: Record<string, string> = {}) =>
  zip({ '[Content_Types].xml': TIPLER, 'word/document.xml': '<w:document/>', ...ek });

function pdf(govde: string, akis?: string): Buffer {
  const parcalar = [Buffer.from(`%PDF-1.7\n1 0 obj\n<< ${govde} >>\nendobj\n`)];
  if (akis !== undefined) {
    parcalar.push(Buffer.from('2 0 obj\n<< /Filter /FlateDecode >>\nstream\n'), deflateSync(Buffer.from(akis)), Buffer.from('\nendstream\nendobj\n'));
  }
  parcalar.push(Buffer.from('trailer\n<< /Root 1 0 R >>\n%%EOF\n'));
  return Buffer.concat(parcalar);
}

const kod = (fn: () => unknown) => {
  try { fn(); } catch (e) { return (e as { getResponse?: () => { code?: string } }).getResponse?.().code ?? (e as Error).message; }
  return 'OK';
};

describe('cleanDocument', () => {
  it('düz PDF kabul edilir, tür ve ad içerikten', () => {
    const d = cleanDocument(pdf('/Type /Catalog', 'BT /F1 12 Tf (Merhaba) Tj ET'), 'C:\\yol\\Rapor 2026.exe');
    expect(d.mime).toBe('application/pdf');
    expect(d.name).toBe('Rapor 2026.pdf');
    expect(d.thumb.length).toBe(0);
  });

  it('JavaScript / başlatma / şifreli PDF reddedilir (kaçışlı ve sıkıştırılmış hâli dahil)', () => {
    expect(kod(() => cleanDocument(pdf('/OpenAction << /S /JavaScript /JS (app.alert(1)) >>'), 'a.pdf'))).toBe('DOCUMENT_UNSAFE');
    expect(kod(() => cleanDocument(pdf('/S /J#61vaScript'), 'a.pdf'))).toBe('DOCUMENT_UNSAFE');
    expect(kod(() => cleanDocument(pdf('/Type /Catalog', '<< /S /Launch /F (cmd.exe) >>'), 'a.pdf'))).toBe('DOCUMENT_UNSAFE');
    expect(kod(() => cleanDocument(pdf('/Encrypt 5 0 R'), 'a.pdf'))).toBe('DOCUMENT_UNSAFE');
  });

  it('sonu olmayan PDF ve tanınmayan dosya geçersiz', () => {
    expect(kod(() => cleanDocument(Buffer.from('%PDF-1.7\nyarım'), 'a.pdf'))).toBe('DOCUMENT_INVALID');
    expect(kod(() => cleanDocument(Buffer.from('MZ\x90\x00 program'), 'a.docx'))).toBe('DOCUMENT_INVALID');
  });

  it('Word ve Excel tanınır; adı .docm olsa da içerik docx ise .docx olur', () => {
    expect(cleanDocument(docx(), 'not.docm').name).toBe('not.docx');
    const x = cleanDocument(zip({ '[Content_Types].xml': TIPLER, 'xl/workbook.xml': '<workbook/>' }), 'tablo.xlsx');
    expect(x.mime).toContain('spreadsheetml');
  });

  it('makro, ActiveX, gömülü program, dış şablon ve şifreli girdi reddedilir', () => {
    expect(kod(() => cleanDocument(docx({ 'word/vbaProject.bin': 'x' }), 'a.docx'))).toBe('DOCUMENT_UNSAFE');
    expect(kod(() => cleanDocument(docx({ 'word/activeX/activeX1.xml': 'x' }), 'a.docx'))).toBe('DOCUMENT_UNSAFE');
    expect(kod(() => cleanDocument(docx({ 'word/embeddings/oleObject1.bin': 'x' }), 'a.docx'))).toBe('DOCUMENT_UNSAFE');
    expect(kod(() => cleanDocument(zip({ '[Content_Types].xml': '<Types><Override ContentType="application/vnd.ms-word.document.macroEnabled.main+xml"/></Types>', 'word/document.xml': 'x' }), 'a.docx'))).toBe('DOCUMENT_UNSAFE');
    const sablon = '<Relationships><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/attachedTemplate" Target="http://kotu.example/t.dotm" TargetMode="External"/></Relationships>';
    expect(kod(() => cleanDocument(docx({ 'word/_rels/settings.xml.rels': sablon }), 'a.docx'))).toBe('DOCUMENT_UNSAFE');
    expect(kod(() => cleanDocument(zip({ '[Content_Types].xml': TIPLER, 'word/document.xml': 'x' }, { encrypted: true }), 'a.docx'))).toBe('DOCUMENT_UNSAFE');
  });

  it('dış köprü (hyperlink) ve yazıcı ayarı serbest', () => {
    const kopru = '<Relationships><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://ornek.com" TargetMode="External"/></Relationships>';
    expect(kod(() => cleanDocument(docx({ 'word/_rels/document.xml.rels': kopru, 'word/printerSettings/printerSettings1.bin': 'x' }), 'a.docx'))).toBe('OK');
  });

  it('içinde Word de Excel de olmayan ZIP geçersiz', () => {
    expect(kod(() => cleanDocument(zip({ 'a.txt': 'x' }), 'arsiv.zip'))).toBe('DOCUMENT_INVALID');
  });

  it('CSV yalnız .csv adıyla ve düz metinse kabul edilir', () => {
    expect(cleanDocument(Buffer.from('ad;tutar\nAli;5\n'), 'liste.csv').mime).toBe('text/csv');
    expect(kod(() => cleanDocument(Buffer.from('ad;tutar\nAli;5\n'), 'liste.txt'))).toBe('DOCUMENT_INVALID');
    expect(kod(() => cleanDocument(Buffer.from('ad\x00\x01;tutar\n'), 'liste.csv'))).toBe('DOCUMENT_INVALID');
  });
});

describe('csvTemizle', () => {
  const t = (s: string) => csvTemizle(Buffer.from(s, 'latin1')).toString('latin1');
  it('formül gibi başlayan hücreye tek tırnak eklenir, sayılar ve metin içi dokunulmaz', () => {
    expect(t('=1+1;ad\n+SUM(A1);@x\n-5;a=b\n')).toBe("'=1+1;ad\n'+SUM(A1);'@x\n-5;a=b\n");
  });
  it('tırnaklı hücrede tırnağın içine eklenir', () => {
    expect(t('"=HYPERLINK(1)",b\r\n"-3,5",c')).toBe('"\'=HYPERLINK(1)",b\r\n"-3,5",c');
  });
});

describe('dosyaAdi', () => {
  it('yol ve tehlikeli karakterler atılır, boşsa "belge"', () => {
    expect(dosyaAdi('../../etc/pa<ss>wd', 'pdf')).toBe('passwd.pdf');
    expect(dosyaAdi('...', 'csv')).toBe('belge.csv');
  });
});
