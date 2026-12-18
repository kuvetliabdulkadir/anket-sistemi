// Excel sayı biçimleri: hücredeki ham sayıyı Excel'in gösterdiği gibi yazar (tarih, saat, para, yüzde, ondalık).
// Türkçe Excel gibi: binlik ayıracı nokta, ondalık virgül. Kesirli biçimler (# ?/?) genel sayı olarak yazılır.

/** Excel'in yerleşik biçimleri (numFmtId → biçim); Türkçe bölge ayarına göre */
export const YERLESIK: Record<number, string> = {
  0: 'General', 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 11: '0.00E+00',
  14: 'dd.mm.yyyy', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM',
  20: 'hh:mm', 21: 'hh:mm:ss', 22: 'dd.mm.yyyy hh:mm', 37: '#,##0;-#,##0', 38: '#,##0;-#,##0',
  39: '#,##0.00;-#,##0.00', 40: '#,##0.00;-#,##0.00', 44: '#,##0.00 "₺"', 45: 'mm:ss', 46: '[h]:mm:ss',
  47: 'mm:ss.0', 48: '##0.0E+0', 49: '@',
};

const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const GUNLER = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
const iki = (n: number) => String(n).padStart(2, '0');

/** Tırnaklı metin ve \x kaçışları dışında ; ile bölümlere ayırır */
function bolumler(kod: string): string[] {
  const out: string[] = [];
  let cur = '';
  for (let i = 0; i < kod.length; i++) {
    const ch = kod[i]!;
    if (ch === '"') { const j = kod.indexOf('"', i + 1); const son = j < 0 ? kod.length : j; cur += kod.slice(i, son + 1); i = son; }
    else if (ch === '\\') { cur += kod.slice(i, i + 2); i++; }
    else if (ch === ';') { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

/** Biçimde tarih/saat parçası var mı (tırnaklı metin ve [renk] dışında) */
export function tarihMi(kod: string): boolean {
  const temiz = kod.replace(/"[^"]*"|\\.|\[(?!h\]|m\]|s\])[^\]]*\]/gi, '');
  return /[ymdhs]/i.test(temiz) && !/^[#0?,. %E+-]*$/i.test(temiz);
}

/** Excel seri numarası → UTC tarih (1900 sistemi; 1904 işaretliyse kaydırılır) */
export function seriTarih(seri: number, date1904 = false): Date {
  return new Date(Math.round(((date1904 ? seri + 1462 : seri) - 25569) * 86400000));
}

function tarihYaz(kod: string, seri: number, date1904: boolean): string {
  const d = seriTarih(seri, date1904);
  const ogleden = /AM\/PM|A\/P/i.test(kod);
  const parcalar = kod.match(/"[^"]*"|\\.|\[h+\]|\[m+\]|\[s+\]|\[[^\]]*\]|yyyy|yy|mmmmm|mmmm|mmm|mm|m|dddd|ddd|dd|d|hh|h|ss|s|AM\/PM|A\/P|\.0+|./gi) ?? [];
  let out = '';
  parcalar.forEach((p, i) => {
    const k = p.toLowerCase();
    // "m" dakika mı ay mı: önce saat ya da sonra saniye varsa dakika
    const onceki = parcalar.slice(0, i).reverse().find((x) => /^[ymdhs]/i.test(x))?.toLowerCase() ?? '';
    const sonraki = parcalar.slice(i + 1).find((x) => /^[ymdhs]/i.test(x))?.toLowerCase() ?? '';
    const dakika = (k === 'm' || k === 'mm') && (onceki.startsWith('h') || sonraki.startsWith('s'));
    const saat = d.getUTCHours();
    if (p.startsWith('"')) out += p.slice(1, -1);
    else if (p.startsWith('\\')) out += p.slice(1);
    else if (/^\[h+\]$/i.test(p)) out += Math.floor(seri * 24);
    else if (/^\[m+\]$/i.test(p)) out += Math.floor(seri * 1440);
    else if (/^\[s+\]$/i.test(p)) out += Math.floor(seri * 86400);
    else if (p.startsWith('[')) { /* renk / bölge etiketi */ }
    else if (k === 'yyyy') out += d.getUTCFullYear();
    else if (k === 'yy') out += iki(d.getUTCFullYear() % 100);
    else if (dakika) out += k === 'mm' ? iki(d.getUTCMinutes()) : d.getUTCMinutes();
    else if (k === 'mmmmm') out += AYLAR[d.getUTCMonth()]![0];
    else if (k === 'mmmm') out += AYLAR[d.getUTCMonth()];
    else if (k === 'mmm') out += AYLAR[d.getUTCMonth()]!.slice(0, 3);
    else if (k === 'mm') out += iki(d.getUTCMonth() + 1);
    else if (k === 'm') out += d.getUTCMonth() + 1;
    else if (k === 'dddd') out += GUNLER[d.getUTCDay()];
    else if (k === 'ddd') out += GUNLER[d.getUTCDay()]!.slice(0, 3);
    else if (k === 'dd') out += iki(d.getUTCDate());
    else if (k === 'd') out += d.getUTCDate();
    else if (k === 'hh' || k === 'h') { const h = ogleden ? (saat % 12 || 12) : saat; out += k === 'hh' ? iki(h) : h; }
    else if (k === 'ss') out += iki(d.getUTCSeconds());
    else if (k === 's') out += d.getUTCSeconds();
    else if (k === 'am/pm') out += saat < 12 ? 'ÖÖ' : 'ÖS';
    else if (k === 'a/p') out += saat < 12 ? 'Ö' : 'S';
    else if (k.startsWith('.0')) out += ',' + String(d.getUTCMilliseconds()).padStart(3, '0').slice(0, k.length - 1);
    else out += p;
  });
  return out;
}

export function genelSayi(v: number): string {
  if (Math.abs(v) >= 1e11 || (v !== 0 && Math.abs(v) < 1e-9)) return v.toExponential(5).replace('.', ',').replace('e', 'E');
  return v.toLocaleString('tr-TR', { maximumFractionDigits: 10, useGrouping: false });
}

function sayiYaz(bolum: string, v: number, eksiYaz: boolean): string {
  // Metinleri ve süsleri çöz: "₺", \x, _x (boşluk), *x (dolgu), [Red], [$₺-41F]
  let duz = '';
  for (let i = 0; i < bolum.length; i++) {
    const ch = bolum[i]!;
    if (ch === '"') { const j = bolum.indexOf('"', i + 1); const son = j < 0 ? bolum.length : j; duz += '\u0001' + bolum.slice(i + 1, son) + '\u0002'; i = son; }
    else if (ch === '\\') { duz += '\u0001' + (bolum[i + 1] ?? '') + '\u0002'; i++; }
    else if (ch === '_') { duz += ' '; i++; }
    else if (ch === '*') i++;
    else if (ch === '[') {
      const j = bolum.indexOf(']', i);
      const ic = bolum.slice(i + 1, j < 0 ? bolum.length : j);
      if (ic.startsWith('$')) duz += '\u0001' + ic.slice(1).split('-')[0] + '\u0002';
      i = j < 0 ? bolum.length : j;
    } else duz += ch;
  }
  // Sayı kalıbı: ilk 0/#/? ile son 0/#/?/./,/% arası (metin içleri hariç)
  const kalip = /[0#?][0#?,.]*(?:E[+-][0#]+)?/i.exec(duz.replace(/\u0001[^\u0002]*\u0002/g, (m) => '\u0003'.repeat(m.length)));
  const metin = (s: string) => s.replace(/[\u0001\u0002]/g, '');
  if (!kalip) return metin(duz);
  const desen = kalip[0];
  const once = metin(duz.slice(0, kalip.index));
  const sonra = metin(duz.slice(kalip.index + desen.length));
  if (/%/.test(duz.replace(/\u0001[^\u0002]*\u0002/g, ''))) v *= 100;
  const [tam = '', kesir = ''] = desen.split(/E/i)[0]!.split('.');
  const ondalik = (kesir.match(/[0#?]/g) ?? []).length;
  const enAz = (kesir.match(/0/g) ?? []).length;
  let sayi: string;
  if (/E/i.test(desen)) sayi = Math.abs(v).toExponential(ondalik).replace('.', ',').replace('e', 'E');
  else {
    // Sondaki virgüller binlere böler (#,##0, → bin)
    const bol = (/,+$/.exec(tam)?.[0].length ?? 0);
    sayi = (Math.abs(v) / 1000 ** bol).toLocaleString('tr-TR', {
      minimumFractionDigits: enAz, maximumFractionDigits: ondalik, useGrouping: /,(?=.*[0#?])/.test(tam),
      minimumIntegerDigits: Math.max(1, (tam.match(/0/g) ?? []).length),
    });
  }
  return (eksiYaz && v < 0 ? '-' : '') + once + sayi + sonra;
}

/** Hücre değerini biçimiyle yazar */
export function bicimle(v: number, kod: string, date1904 = false): string {
  if (!kod || /^general$/i.test(kod)) return genelSayi(v);
  if (kod === '@') return genelSayi(v);
  const b = bolumler(kod);
  // Bölümler: pozitif ; negatif ; sıfır ; metin
  const bolum = v < 0 && b.length > 1 ? b[1]! : v === 0 && b.length > 2 ? b[2]! : b[0]!;
  if (tarihMi(bolum)) return tarihYaz(bolum, v, date1904);
  if (/^general$/i.test(bolum.trim())) return genelSayi(v);
  return sayiYaz(bolum, v, !(v < 0 && b.length > 1));
}
