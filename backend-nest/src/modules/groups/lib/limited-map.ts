// Sınırlı paralel eşleme: liste ucunun grup başına sorguları veritabanı havuzunu doldurmasın.
// 500 dinamik grupta hepsi aynı anda gidince havuz (10 bağlantı) dolup başka kullanıcıların
// istekleri bekliyordu (ölçüm 7 Aralık 2026: hafif istek 13 → 776 ms).

/** `fn`'i her öğe için çalıştırır; aynı anda en çok `sinir` iş. Sonuç sırası girdi sırasıdır. */
export async function sinirliParalel<T, R>(
  ogeler: readonly T[],
  sinir: number,
  fn: (oge: T) => Promise<R>,
): Promise<R[]> {
  const sonuc: R[] = [];
  let sira = 0;
  const isci = async () => {
    while (sira < ogeler.length) {
      const i = sira++;
      sonuc[i] = await fn(ogeler[i]!);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(sinir, ogeler.length) }, isci),
  );
  return sonuc;
}
