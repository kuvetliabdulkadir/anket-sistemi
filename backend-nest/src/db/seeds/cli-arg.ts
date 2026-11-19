// Komut satırı argümanlarının kabuk kaçışını çözer.
//
// NEDEN VAR: Windows'ta npm, script'i cmd.exe üzerinden çalıştırır ve argümanlardaki
// özel karakterlerin önüne '^' kaçışı koyar. Bu '^' argümanın İÇİNDE kalır, yani
//   npm run seed:admin -- "ad@ornek.com" "Deneme123!"
// komutu veritabanına "Deneme123^!" yazar; kullanıcı doğru parolayı girse bile
// özet eşleşmez ve giriş "e-posta veya parola hatalı" der. Arıza buradan çıktı.
//
// Not: komut npm'siz çalıştırılırsa kaçış hiç olmaz, bu yüzden kural kaçışsız metni
// bozmayacak şekilde yazıldı:
//   node --env-file=.env dist/db/seeds/seed-admin.js "ad@ornek.com" "Deneme123!"

/**
 * cmd.exe'nin eklediği '^' kaçışlarını çözer ve baş/son boşluğu atar.
 *
 * Kural: '^' + bir karakter → o karakter. Böylece '^!' → '!' olurken,
 * cmd'nin gerçek şapkayı ikizlemesi ('^^') de doğru biçimde tek '^'a iner —
 * yani parolasında gerçekten '^' olan kullanıcı mağdur olmaz.
 * Sondaki tek başına kalan '^' atılır (kaçışlayacağı karakter yok).
 */
export function cmdKacisiniCoz(deger: string): string {
  return deger.replace(/\^(.)/g, '$1').replace(/\^$/, '').trim();
}
