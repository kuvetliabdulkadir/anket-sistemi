// CSV önizlemesi: UTF-8 değilse Windows-1254 (Türkçe Excel) sayılır; ayraç ; , ya da sekme ilk satıra göre seçilir.
import { SATIR_SINIRI, SUTUN_SINIRI } from './xlsx';

export function decodeText(buf: ArrayBuffer): string {
  let s: string;
  try {
    s = new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    s = new TextDecoder('windows-1254').decode(buf);
  }
  return s.replace(/^\uFEFF/, '');
}

export function readCsv(buf: ArrayBuffer): { rows: string[][]; truncated: boolean } {
  const s = decodeText(buf);
  const ilk = s.slice(0, s.search(/\r?\n|$/));
  const say = (c: string) => ilk.split(c).length;
  const ayrac = [';', ',', '\t'].reduce((a, b) => (say(b) > say(a) ? b : a));
  const rows: string[][] = [];
  let satir: string[] = [];
  let hucre = '';
  let tirnak = false;
  let truncated = false;
  const hucreBitir = () => { if (satir.length < SUTUN_SINIRI) satir.push(hucre); else truncated = true; hucre = ''; };
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (tirnak) {
      if (ch === '"' && s[i + 1] === '"') { hucre += '"'; i++; }
      else if (ch === '"') tirnak = false;
      else hucre += ch;
    } else if (ch === '"' && hucre === '') tirnak = true;
    else if (ch === ayrac) hucreBitir();
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      hucreBitir();
      rows.push(satir);
      satir = [];
      if (rows.length >= SATIR_SINIRI) { truncated = i < s.length - 1; return { rows, truncated }; }
    } else hucre += ch;
  }
  if (hucre !== '' || satir.length) { hucreBitir(); rows.push(satir); }
  return { rows, truncated };
}
