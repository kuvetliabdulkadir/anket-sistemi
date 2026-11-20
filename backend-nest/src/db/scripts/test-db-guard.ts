// e2e testleri için veritabanı kilidi (Faz 4 / 4.12, 20 Kasım kullanıcı kararı).
// Testler her koşuda yeni deneme kiracıları yazar; geliştirme veritabanında birikmesinler diye
// yalnız localhost'taki ve adı _test ile biten bir veritabanına izin verilir.

/** Bağlantı adresindeki veritabanı adı; uygun değilse açıklamalı hata. */
export function testVeritabani(url: string | undefined): string {
  if (!url)
    throw new Error(
      'DATABASE_URL tanımlı değil (.env ve .env.test dosyalarına bak).',
    );
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new Error('DATABASE_URL okunamadı.');
  }
  const ad = decodeURIComponent(u.pathname.replace(/^\//, ''));
  if (!['localhost', '127.0.0.1'].includes(u.hostname)) {
    throw new Error(
      `Test veritabanı yalnız localhost'ta olabilir (şu an: ${u.hostname}).`,
    );
  }
  if (!/^[a-z0-9_]+_test$/.test(ad)) {
    throw new Error(
      `e2e testleri yalnız adı _test ile biten veritabanında koşar (şu an: "${ad}"). ` +
        'backend-nest/.env.test dosyasına DATABASE_URL=...anket_test yazın, sonra npm run db:test:prepare.',
    );
  }
  return ad;
}
