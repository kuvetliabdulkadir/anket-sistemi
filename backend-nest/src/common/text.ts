// Metin normalleştirme. Kurallar frontend ile BİREBİR aynı olmalı
// (frontend/packages/api/src/mock/data/normalize.ts): ekran "bu ad zaten var" dediğinde
// sunucu da aynı kararı vermeli, yoksa kullanıcı kaydedemediği bir adı neden
// kaydedemediğini anlamaz.
//
// Karşılaştırma Postgres'te değil burada yapılıyor: lower() Türkçe İ/ı çiftinde yanlış
// sonuç verir ve veritabanı collation'ına bağımlı kalmak istemiyoruz.

/** Baş/son boşluk atılır, aradaki boşluklar teke iner. */
export const squash = (s: string): string => s.trim().replace(/\s+/g, ' ');

/** Türkçe kurala göre küçük harf ("IŞIK" → "ışık"). */
export const trLower = (s: string): string => squash(s).toLocaleLowerCase('tr');

/**
 * Benzerlik karşılaştırması: Türkçe karakterler sadeleşir, böylece "Ayşe" ile "Ayse"
 * aynı sayılır. Yalnız karşılaştırmada kullanılır; saklanan değer bozulmaz.
 */
export const fold = (s: string): string =>
  trLower(s)
    .replace(/ç/g, 'c')
    .replace(/ğ/g, 'g')
    .replace(/ı/g, 'i')
    .replace(/i̇/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ş/g, 's')
    .replace(/ü/g, 'u');

/**
 * Ad/soyad yazımı: her kelimenin baş harfi Türkçe kurala göre büyük, kalanı küçük
 * ("aHMET yILMAZ" → "Ahmet Yılmaz"). Kullanıcı nasıl yazarsa yazsın kayıt tek biçimde durur.
 */
export const titleCase = (s: string): string =>
  squash(s)
    .split(' ')
    .map((w) => (w ? w.charAt(0).toLocaleUpperCase('tr') + w.slice(1).toLocaleLowerCase('tr') : w))
    .join(' ');

/** Kod/sicil gibi referanslar: boşluksuz ve büyük harf ("ab 12" → "AB12"). */
export const normRef = (s: string): string => s.replace(/\s+/g, '').toLocaleUpperCase('tr');
