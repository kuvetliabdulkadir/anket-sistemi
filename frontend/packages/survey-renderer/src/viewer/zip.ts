// Tarayıcıda küçük ZIP okuyucu (Word/Excel önizlemesi): merkez dizin + yerleşik DecompressionStream.
// Dış kütüphane yok. Yalnız okunur; dosya çalıştırılmaz.
export type ZipFiles = Map<string, () => Promise<string>>;

export function readZip(buf: ArrayBuffer): ZipFiles {
  const v = new DataView(buf);
  const u8 = new Uint8Array(buf);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
    if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('ZIP');
  const adet = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const out: ZipFiles = new Map();
  for (let i = 0; i < adet; i++) {
    if (p + 46 > u8.length || v.getUint32(p, true) !== 0x02014b50) throw new Error('ZIP');
    const yontem = v.getUint16(p + 10, true);
    const boyut = v.getUint32(p + 20, true);
    const n = v.getUint16(p + 28, true);
    const e = v.getUint16(p + 30, true);
    const c = v.getUint16(p + 32, true);
    const yerel = v.getUint32(p + 42, true);
    out.set(dec.decode(u8.subarray(p + 46, p + 46 + n)), async () => {
      const bas = yerel + 30 + v.getUint16(yerel + 26, true) + v.getUint16(yerel + 28, true);
      const veri = u8.slice(bas, bas + boyut);
      if (yontem === 0) return dec.decode(veri);
      if (yontem !== 8) throw new Error('ZIP');
      const akis = new Blob([veri]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new Response(akis).text();
    });
    p += 46 + n + e + c;
  }
  return out;
}
