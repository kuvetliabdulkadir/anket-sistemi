// e2e test veritabanını hazırlar. Göç ve izin kataloğu ardından package.json'daki komutla gelir.
//
// Kullanım: npm run db:test:prepare   → yoksa oluşturur (varsa dokunmaz)
//           npm run db:test:reset     → silip baştan oluşturur (--fresh)
// Bağlantı .env.test'teki DATABASE_URL'den; yalnız localhost ve adı _test ile biten veritabanı.
import { Pool } from 'pg';
import { testVeritabani } from './test-db-guard.js';

const SIFIRDAN = process.argv.includes('--fresh');

/** Göç kaydı olmayan ama tablosu olan veritabanı: başka bir dönemden kalmış, göç uygulanamaz. */
async function eskiMi(url: string): Promise<boolean> {
  const pool = new Pool({ connectionString: url });
  try {
    const { rows } = await pool.query<{ kayit: boolean; tablo: number }>(`
      SELECT to_regclass('public.schema_migrations') IS NOT NULL AS kayit,
             (SELECT count(*)::int FROM information_schema.tables
               WHERE table_schema NOT IN ('pg_catalog', 'information_schema')) AS tablo`);
    return !rows[0]!.kayit && rows[0]!.tablo > 0;
  } finally {
    await pool.end();
  }
}

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL!;
  const ad = testVeritabani(url);
  // Oluşturmak / silmek için sunucunun varsayılan "postgres" veritabanına bağlanılır
  const yonetim = new URL(url);
  yonetim.pathname = '/postgres';
  const pool = new Pool({ connectionString: yonetim.toString() });
  try {
    // ad testVeritabani'nda [a-z0-9_] ile sınırlı: tırnaklamak güvenli
    if (SIFIRDAN) {
      await pool.query(`DROP DATABASE IF EXISTS "${ad}" WITH (FORCE)`);
      console.log(`${ad} silindi.`);
    }
    const var_ = await pool.query(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      [ad],
    );
    if (!var_.rowCount) {
      await pool.query(`CREATE DATABASE "${ad}"`);
      console.log(`${ad} oluşturuldu.`);
    } else if (await eskiMi(url)) {
      throw new Error(
        `${ad} var ama göç kaydı yok (eski bir veritabanı). Silip baştan kurmak için: npm run db:test:reset`,
      );
    } else {
      console.log(
        `${ad} zaten var; eksik göçler ve izin kataloğu uygulanacak.`,
      );
    }
  } finally {
    await pool.end();
  }
}

await main();
