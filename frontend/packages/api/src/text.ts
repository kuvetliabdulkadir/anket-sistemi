// Ad karşılaştırma kuralı (tasarım 7.6.4): kategori, kişi adı vb. tekrar kontrolünde kullanılır.
// Aynı kural sunucuda da uygulanır; arayüzdeki kontrol yalnız erken uyarı içindir.

/** Türkçe küçük harfe çevirir, baş/son boşlukları ve çift boşlukları temizler ("İş  Güvenliği" → "iş güvenliği") */
export function normalizeName(s: string): string {
  return s.trim().replace(/\s+/g, ' ').toLocaleLowerCase('tr');
}

/** Türkçe harfleri de sadeleştirir ("iş güvenliği" ile "is guvenligi" aynı çıkar) */
export function foldName(s: string): string {
  return normalizeName(s)
    .replace(/ç/g, 'c')
    .replace(/ğ/g, 'g')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ş/g, 's')
    .replace(/ü/g, 'u');
}

/**
 * Yeni adı mevcut listeyle karşılaştırır.
 * same: birebir aynı (büyük/küçük harf farkı dahil) → oluşturulamaz.
 * similar: yalnız Türkçe harf farkı var ("Is Guvenligi") → uyarı.
 */
export function matchName<T extends { name: string }>(name: string, list: T[]): { kind: 'same' | 'similar'; item: T } | null {
  const n = normalizeName(name);
  const f = foldName(name);
  if (!n) return null;
  const same = list.find((x) => normalizeName(x.name) === n);
  if (same) return { kind: 'same', item: same };
  const similar = list.find((x) => foldName(x.name) === f);
  return similar ? { kind: 'similar', item: similar } : null;
}
