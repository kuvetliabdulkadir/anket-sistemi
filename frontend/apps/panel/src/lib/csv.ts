// Excel'in açabileceği CSV dosyası üretir ve indirir.
// Güvenlik (tasarım 11.1): =, +, -, @ ile başlayan hücre Excel'de formül olarak çalışabilir
// (formül enjeksiyonu). Bu hücrelerin başına ' konur, böylece düz metin olarak açılır.

const RISKY = /^[=+\-@\t\r]/;

function cell(value: string | number | null | undefined): string {
  let s = value === null || value === undefined ? '' : String(value);
  if (typeof value === 'string' && RISKY.test(s)) s = `'${s}`;
  // Ayraç, tırnak veya satır sonu varsa tırnak içine al
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Satırları CSV'ye çevirir. Türkçe Excel ayraç olarak ; bekler; BOM ile Türkçe harfler doğru açılır. */
export function toCsv(rows: (string | number | null | undefined)[][]): string {
  return '﻿' + rows.map((r) => r.map(cell).join(';')).join('\r\n');
}

export function downloadCsv(fileName: string, rows: (string | number | null | undefined)[][]) {
  const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${fileName}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
