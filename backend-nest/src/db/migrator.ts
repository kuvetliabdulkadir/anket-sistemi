// src/db/sql altındaki .sql dosyalarını ada göre sırayla uygular.
// Her dosya kendi transaction'ında çalışır; hata olursa o dosya tamamen geri alınır.
// Uygulananlar public.schema_migrations'ta tutulduğu için komut tekrar çalıştırılabilir.
//
// Kullanım: npm run db:migrate
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Pool } from 'pg';

const SQL_DIR = join(process.cwd(), 'src', 'db', 'sql');

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL tanımlı değil (.env dosyasına bak).');
  }

  const pool = new Pool({ connectionString });
  try {
    // Kayıt tablosu. Şemalardan önce kurulur, bu yüzden public altında.
    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.schema_migrations (
        filename   text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    const applied = new Set<string>(
      (await pool.query<{ filename: string }>('SELECT filename FROM public.schema_migrations')).rows.map(
        (r) => r.filename,
      ),
    );

    const files = (await readdir(SQL_DIR)).filter((f) => f.endsWith('.sql')).sort();
    const pending = files.filter((f) => !applied.has(f));

    if (pending.length === 0) {
      console.log(`Uygulanacak dosya yok (${files.length} dosyanın hepsi uygulanmış).`);
      return;
    }

    for (const file of pending) {
      const sql = await readFile(join(SQL_DIR, file), 'utf8');
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query('INSERT INTO public.schema_migrations (filename) VALUES ($1)', [file]);
        await client.query('COMMIT');
        console.log(`✓ ${file}`);
      } catch (err) {
        await client.query('ROLLBACK');
        console.error(`✗ ${file} — geri alındı`);
        throw err;
      } finally {
        client.release();
      }
    }

    console.log(`${pending.length} dosya uygulandı.`);
  } finally {
    await pool.end();
  }
}

await main();
