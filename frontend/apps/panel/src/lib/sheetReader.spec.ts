import { describe, expect, it } from 'vitest';
import { decodeCsv, guessHeaderRow, parseCsv } from './sheetReader';

describe('panel · sheetReader (CSV ayrıştırma, kodlama ve başlık tespiti)', () => {
  it('noktalı virgül, virgül ve sekme ayracı otomatik seçilir; baştaki sıfır korunur', () => {
    expect(parseCsv('Sicil;Ad;Telefon\r\n0042;Ayşe;05321234567')).toEqual([
      ['Sicil', 'Ad', 'Telefon'],
      ['0042', 'Ayşe', '05321234567'],
    ]);
    expect(parseCsv('Ad,Not\n"Yılmaz, Ali","İki ""tırnak"" var"')).toEqual([
      ['Ad', 'Not'],
      ['Yılmaz, Ali', 'İki "tırnak" var'],
    ]);
    expect(parseCsv('Kod\tAd\nA1\tMerkez')).toEqual([
      ['Kod', 'Ad'],
      ['A1', 'Merkez'],
    ]);
  });

  it('decodeCsv UTF-8 BOM karakterini temizler ve geçersiz UTF-8 baytlarında windows-1254 kullanır', () => {
    const utf8Bom = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('Şube;Çalışan')]);
    const r1 = decodeCsv(utf8Bom.buffer);
    expect(r1.encoding).toBe('utf-8');
    expect(r1.text).toBe('Şube;Çalışan');

    // Windows-1254: Ş=0xDE, ı=0xFD, ğ=0xF0
    const win1254 = new Uint8Array([0xde, 0xfd, 0xf0]);
    const r2 = decodeCsv(win1254.buffer);
    expect(r2.encoding).toBe('windows-1254');
    expect(r2.text).toBe('Şığ');
  });

  it('guessHeaderRow üstteki boş veya tek hücreli başlık satırlarını atlar', () => {
    const rows = [
      ['Özbağ Personel Listesi', '', '', ''],
      ['', '', '', ''],
      ['Sicil', 'Ad Soyad', 'Birim', 'Telefon'],
      ['1001', 'Ali Kaya', 'Merkez', '05321112233'],
    ];
    expect(guessHeaderRow(rows)).toBe(2);
    expect(guessHeaderRow([])).toBe(0);
  });
});
