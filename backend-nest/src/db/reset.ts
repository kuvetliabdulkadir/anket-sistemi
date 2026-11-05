// Geliştirme aracı: bütün şemaları ve migration kaydını siler.
// Laravel'in migrate:fresh komutunun yerini tutar; SQL dosyalarında DROP SCHEMA satırı olmasın diye ayrı duruyor.
//
// Kullanım: npm run db:reset   (yalnız geliştirmede; üretimde çalıştırılmaz)
import { Pool } from 'pg';

// docs/anket-sistemi-schema.sql içindeki 10 mantıksal şema.
const SCHEMAS = ['audit', 'act', 'report', 'resp', 'dist', 'survey', 'people', 'org', 'iam', 'sys'];

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL tanımlı değil (.env dosyasına bak).');
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('db:reset üretimde çalıştırılamaz.');
  }
  // Güvenlik kilidi: eski Laravel veritabanı "anket" korunuyor, yanlışlıkla silinmesin.
  if (/\/anket(\?|$)/.test(connectionString)) {
    throw new Error('Bu komut "anket" veritabanında çalıştırılamaz (eski Laravel verisi). anket_nest kullan.');
  }

  const pool = new Pool({ connectionString });
  try {
    for (const schema of SCHEMAS) {
      await pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    }
    await pool.query('DROP TABLE IF EXISTS public.schema_migrations');
    console.log(`${SCHEMAS.length} şema ve migration kaydı silindi. Şimdi: npm run db:migrate`);
  } finally {
    await pool.end();
  }
}

await main();
