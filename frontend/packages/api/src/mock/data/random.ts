// Tohumlu rastgele sayı üreticisi: her açılışta AYNI hayali veri üretilir
// (tanıtımda ekranlar her seferinde aynı görünsün diye).

export function createRandom(seed: number) {
  let s = seed >>> 0;
  // mulberry32 algoritması: küçük, hızlı, tekrarlanabilir
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    /** min ile max arası tam sayı (ikisi dahil) */
    int: (min: number, max: number) => Math.floor(next() * (max - min + 1)) + min,
    /** Diziden rastgele bir öğe */
    pick: <T>(arr: readonly T[]) => arr[Math.floor(next() * arr.length)],
  };
}
