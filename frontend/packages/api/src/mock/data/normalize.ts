// Kayıt bütünlüğü için normalleştirme (tasarım 7.6.4-1). Elle ekleme, düzenleme ve Excel içe aktarma aynı kuralları kullanır.
//   - Ad: boşluklar sadeleşir, Türkçe kurala göre baş harfler büyük ("aHMET yILMAZ" → "Ahmet Yılmaz")
//   - Karşılaştırma Türkçe büyük/küçük harf duyarsız; Türkçe karakter farkı (Ayse/Ayşe) "benzer" sayılır
//   - Telefon tek biçime çevrilir (+905xxxxxxxxx); geçersizse null

export const squash = (s: string) => s.trim().replace(/\s+/g, ' ');
export const trLower = (s: string) => squash(s).toLocaleLowerCase('tr');

export function titleCase(s: string): string {
  return squash(s)
    .split(' ')
    .map((w) => (w ? w.charAt(0).toLocaleUpperCase('tr') + w.slice(1).toLocaleLowerCase('tr') : w))
    .join(' ');
}

/** Türkçe karakterleri sadeleştirir: benzerlik karşılaştırması için ("Şükrü" ~ "sukru") */
export const fold = (s: string) =>
  trLower(s).replace(/ç/g, 'c').replace(/ğ/g, 'g').replace(/ı/g, 'i').replace(/i̇/g, 'i').replace(/ö/g, 'o').replace(/ş/g, 's').replace(/ü/g, 'u');

/** "0532 123 45 67", "5321234567", "+90 532…" → "+905321234567"; yalnız Türkiye cep (5xx) kabul edilir */
export function normPhone(raw: string): string | null {
  let d = raw.replace(/\D/g, '');
  if (d.startsWith('90') && d.length === 12) d = d.slice(2);
  if (d.startsWith('0') && d.length === 11) d = d.slice(1);
  return /^5\d{9}$/.test(d) ? `+90${d}` : null;
}

export const normRef = (s: string) => s.replace(/\s+/g, '').toLocaleUpperCase('tr');
export const maskPhone = (p: string | null) => (p ? `•••• ${p.slice(-4)}` : null);
