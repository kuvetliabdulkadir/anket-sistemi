// Fotoğraf sorusunda belge yükleme (PDF, Word, Excel, CSV): tür uzantıdan değil içerikten anlaşılır.
// Reddedilenler: makro, ActiveX, gömülü program, dışarıdan şablon çeken bağlantı, şifreli dosya,
// JavaScript/başlatma/gömülü dosya içeren PDF, açılınca aşırı büyüyen ZIP (ZIP bombası).
// CSV'de formül saldırısı: = + - @ ile başlayan hücrenin önüne ' eklenir (sayılar hariç).
// Virüs taraması yok (karar: 2026-12-18); indiren cihazın koruması (Korumalı Görünüm, Defender) devrede.
import { inflateRawSync, inflateSync } from 'node:zlib';
import { ApiError } from '../../../common/http/api-error.js';

export const DOCUMENT_LIMIT = 5 * 1024 * 1024;

export const DOCUMENT_MIME = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv',
} as const;
type Tur = keyof typeof DOCUMENT_MIME;

export interface CleanDocument {
  image: Buffer;
  thumb: Buffer;
  name: string;
  mime: string;
}

const gecersiz = () => new ApiError(400, 'DOCUMENT_INVALID'); // tür tanınmadı / bozuk
const guvensiz = () => new ApiError(400, 'DOCUMENT_UNSAFE'); // makro, gömülü kod, şifreli

const ACIK_SINIRI = 100 * 1024 * 1024; // açılmış toplam boyut (ZIP bombası / PDF akışları)

export function cleanDocument(input: Buffer, originalName: string): CleanDocument {
  if (input.length < 8 || input.length > DOCUMENT_LIMIT) throw gecersiz();
  let tur: Tur;
  let image = input;
  if (input.subarray(0, 5).toString('latin1') === '%PDF-') {
    pdfDenetle(input);
    tur = 'pdf';
  } else if (input.readUInt32LE(0) === 0x04034b50) {
    tur = ooxmlDenetle(input);
  } else if (/\.csv$/i.test(originalName)) {
    image = csvTemizle(input);
    tur = 'csv';
  } else {
    throw gecersiz();
  }
  return { image, thumb: Buffer.alloc(0), name: dosyaAdi(originalName, tur), mime: DOCUMENT_MIME[tur] };
}

/* ---------- PDF ---------- */

// Tehlikeli eylemler; #xx kaçışlı adlar (/J#61vaScript) önce çözülür
const PDF_YASAK = /\/(JavaScript|JS|Launch|EmbeddedFiles?|RichMedia|Encrypt|XFA|SubmitForm|ImportData|GoToE)(?![A-Za-z0-9])/;

function pdfYasakVar(metin: string): boolean {
  return PDF_YASAK.test(metin.replace(/#([0-9a-fA-F]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16))));
}

function pdfDenetle(input: Buffer): void {
  const metin = input.toString('latin1');
  if (!metin.slice(-2048).includes('%%EOF')) throw gecersiz();
  if (pdfYasakVar(metin)) throw guvensiz();
  // Sıkıştırılmış akışlar (nesne akışları dahil) açılıp aynı kurala bakılır
  let butce = ACIK_SINIRI;
  const bas = /(?<!end)stream\r?\n/g;
  let m: RegExpExecArray | null;
  while ((m = bas.exec(metin))) {
    const start = m.index + m[0].length;
    const end = metin.indexOf('endstream', start);
    if (end < 0) break;
    bas.lastIndex = end + 'endstream'.length;
    let acik: Buffer;
    try {
      acik = inflateSync(input.subarray(start, end), { maxOutputLength: butce });
    } catch (e) {
      // Flate olmayan akış (görsel vb.) atlanır; bütçe aşımı reddedilir
      if (e instanceof RangeError || (e as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE') throw guvensiz();
      continue;
    }
    butce -= acik.length;
    if (butce <= 0) throw guvensiz();
    if (pdfYasakVar(acik.toString('latin1'))) throw guvensiz();
  }
}

/* ---------- Word / Excel (OOXML = ZIP) ---------- */

interface Girdi {
  ad: string;
  yontem: number;
  sikisik: number;
  acik: number;
  yerel: number;
}

function zipGirdileri(buf: Buffer): Girdi[] {
  // Merkez dizin sonu (EOCD): sondan en çok 64 KB + 22 bayt geriye bakılır
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw gecersiz();
  const adet = buf.readUInt16LE(eocd + 10);
  const dizin = buf.readUInt32LE(eocd + 16);
  if (adet === 0xffff || dizin === 0xffffffff || adet > 5000) throw guvensiz(); // ZIP64 / aşırı girdi
  const out: Girdi[] = [];
  let p = dizin;
  for (let i = 0; i < adet; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw gecersiz();
    const bayrak = buf.readUInt16LE(p + 8);
    if (bayrak & 0x1) throw guvensiz(); // şifreli girdi
    const n = buf.readUInt16LE(p + 28);
    const e = buf.readUInt16LE(p + 30);
    const c = buf.readUInt16LE(p + 32);
    out.push({
      ad: buf.subarray(p + 46, p + 46 + n).toString('utf8'),
      yontem: buf.readUInt16LE(p + 10),
      sikisik: buf.readUInt32LE(p + 20),
      acik: buf.readUInt32LE(p + 24),
      yerel: buf.readUInt32LE(p + 42),
    });
    p += 46 + n + e + c;
  }
  return out;
}

function girdiOku(buf: Buffer, g: Girdi): string {
  const y = g.yerel;
  if (y + 30 > buf.length || buf.readUInt32LE(y) !== 0x04034b50) throw gecersiz();
  const bas = y + 30 + buf.readUInt16LE(y + 26) + buf.readUInt16LE(y + 28);
  const veri = buf.subarray(bas, bas + g.sikisik);
  if (g.yontem === 0) return veri.toString('utf8');
  if (g.yontem !== 8) throw gecersiz();
  try {
    return inflateRawSync(veri, { maxOutputLength: 20 * 1024 * 1024 }).toString('utf8');
  } catch {
    throw guvensiz();
  }
}

function ooxmlDenetle(buf: Buffer): Tur {
  const girdiler = zipGirdileri(buf);
  const toplam = girdiler.reduce((t, g) => t + g.acik, 0);
  if (toplam > ACIK_SINIRI) throw guvensiz();
  const adlar = new Set(girdiler.map((g) => g.ad));
  const tur: Tur | null = adlar.has('word/document.xml') ? 'docx' : adlar.has('xl/workbook.xml') ? 'xlsx' : null;
  if (!tur || !adlar.has('[Content_Types].xml')) throw gecersiz();
  // Makro, ActiveX, gömülü OLE programı (gömülü Excel grafiği .xlsx olduğu için serbest)
  if (girdiler.some((g) => /vbaProject\.bin$|(^|\/)activeX\/|\.bin$/i.test(g.ad) && !/printerSettings/i.test(g.ad))) throw guvensiz();
  for (const g of girdiler) {
    if (g.ad === '[Content_Types].xml' && /macroEnabled/i.test(girdiOku(buf, g))) throw guvensiz();
    if (g.ad.endsWith('.rels')) {
      // Dış bağlantı yalnız köprü (hyperlink) olabilir; dış şablon / OLE / çerçeve reddedilir
      for (const r of girdiOku(buf, g).match(/<Relationship\b[^>]*>/g) ?? []) {
        if (/TargetMode\s*=\s*["']External["']/i.test(r) && !/Type\s*=\s*["'][^"']*\/hyperlink["']/i.test(r)) throw guvensiz();
      }
    }
  }
  return tur;
}

/* ---------- CSV ---------- */

const SAYI = /^-?\d+([.,]\d+)?$/;

/** Düz metin olmalı (NUL/denetim karakteri yok). Formül gibi başlayan hücreye ' eklenir. */
export function csvTemizle(input: Buffer): Buffer {
  // latin1 bayt-bayt eşler: UTF-8 de Windows-1254 de bozulmadan geri yazılır
  const s = input.toString('latin1');
  // eslint-disable-next-line no-control-regex -- CSV içinde kontrol karakteri reddedilir
  if (/[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(s)) throw gecersiz();
  let out = '';
  let tirnak = false;
  let alanBasi = true;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (alanBasi) {
      alanBasi = false;
      let j = i;
      if (ch === '"') j++;
      const ilk = s[j];
      if (ilk !== undefined && '=+-@'.includes(ilk)) {
        let son = j;
        while (son < s.length && !',;\t\r\n"'.includes(s[son]!)) son++;
        if (!SAYI.test(s.slice(j, son))) {
          if (j > i) out += '"';
          out += "'";
          if (j > i) { tirnak = true; continue; }
        }
      }
    }
    if (ch === '"') tirnak = !tirnak;
    else if (!tirnak && (ch === ',' || ch === ';' || ch === '\t' || ch === '\n')) alanBasi = true;
    out += ch;
  }
  return Buffer.from(out, 'latin1');
}

/* ---------- Dosya adı ---------- */

/** Yol ve tehlikeli karakterler atılır; uzantı her zaman tanınan türe göre konur. */
export function dosyaAdi(asil: string, tur: Tur): string {
  const son = asil.split(/[\\/]/).pop() ?? '';
  const govde = son
    .replace(/\.[^.]*$/, '')
    // eslint-disable-next-line no-control-regex -- kontrol karakterleri bilerek ayıklanır
    .replace(/[\x00-\x1F\x7F<>:"|?*]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+/, '')
    .trim()
    .slice(0, 100);
  return `${govde || 'belge'}.${tur}`;
}
