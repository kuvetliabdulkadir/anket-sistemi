// e2e test veritabanını oluşturur (yoksa). Göç ve izin kataloğu ardından package.json'daki
// db:test:prepare komutuyla gelir.
//
// Kullanım: npm run db:test:prepare   (.env.test içinde DATABASE_URL=...anket_test)
import { Pool } from 'pg';
import { testVeritabani } from './test-db-guard.js';

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  const ad = testVeritabani(url);
  // Oluşturmak için sunucunun varsayılan "postgres" veritabanına bağlanılır
  const yonetim = new URL(url!);
  yonetim.pathname = '/postgres';
  const pool = new Pool({ connectionString: yonetim.toString() });
  try {
    const var_ = await pool.query(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      [ad],
    );
    if (var_.rowCount) {
      console.log(`${ad} zaten var; göçler ve izin kataloğu güncellenecek.`);
    } else {
      // ad testVeritabani'nda [a-z0-9_] ile sınırlı: tırnaklamak güvenli
      await pool.query(`CREATE DATABASE "${ad}"`);
      console.log(`${ad} oluşturuldu.`);
    }
  } finally {
    await pool.end();
  }
}

await main();
