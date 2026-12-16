// e2e için RLS'e takılan uygulama rolünü test veritabanında hazırlar (göçlerden sonra çalışır).
// Testlerde uygulama bu rolle (TEST_APP_DATABASE_URL), test verisi sahip rolle (DATABASE_URL) bağlanır.
// Yetkiler Docker'daki anket_api ile aynıdır: docker/db-grants.sql rol adı değiştirilerek uygulanır.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Pool } from 'pg';
import { testVeritabani } from './test-db-guard.js';

async function main(): Promise<void> {
  const sahip = process.env.DATABASE_URL!;
  const uygulama = process.env.TEST_APP_DATABASE_URL;
  if (!uygulama) {
    throw new Error(
      'TEST_APP_DATABASE_URL tanımlı değil. .env.test dosyasına ekleyin, örnek: ' +
        'TEST_APP_DATABASE_URL=postgres://anket_api_test:test_sifre@localhost:5432/anket_test',
    );
  }
  const ad = testVeritabani(sahip);
  if (testVeritabani(uygulama) !== ad) {
    throw new Error('TEST_APP_DATABASE_URL ile DATABASE_URL aynı veritabanını göstermeli.');
  }
  const u = new URL(uygulama);
  const rol = decodeURIComponent(u.username);
  const sifre = decodeURIComponent(u.password);
  if (!/^[a-z_][a-z0-9_]*$/.test(rol) || rol === new URL(sahip).username || !sifre) {
    throw new Error('TEST_APP_DATABASE_URL içinde sahip rolden farklı bir rol adı ve parola olmalı.');
  }

  // Docker yetki dosyası anket_api için yazılmış; rol adı küçük harf/rakam/alt çizgi ile sınırlı.
  const yetkiler = readFileSync(resolve(process.cwd(), '../docker/db-grants.sql'), 'utf8')
    .replace(/\banket_api\b/g, rol);

  const pool = new Pool({ connectionString: sahip });
  try {
    const { rows } = await pool.query<{ ddl: string }>(
      `SELECT format(
         CASE WHEN EXISTS (SELECT FROM pg_roles WHERE rolname = $1) THEN 'ALTER' ELSE 'CREATE' END ||
         ' ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT PASSWORD %L',
         $1::text, $2::text) AS ddl`,
      [rol, sifre],
    );
    await pool.query(rows[0]!.ddl);
    await pool.query(yetkiler);
    console.log(`${rol} rolü ${ad} için hazır (RLS'e takılır).`);
  } finally {
    await pool.end();
  }
}

await main();
