// PostgreSQL bağlantı havuzu ve Kysely örneği.
// Sorgular burada değil, her modülün *.repository.ts dosyasında yazılır.
import { Kysely, PostgresDialect } from 'kysely';
import { Pool } from 'pg';
import type { DB } from './types.generated.js';

export type Database = Kysely<DB>;

export function createDatabase(connectionString: string, poolMax = 10): Database {
  return new Kysely<DB>({
    dialect: new PostgresDialect({
      pool: new Pool({
        connectionString,
        max: poolMax,
        // Bağlantı kurulamazsa sonsuza kadar beklemesin.
        connectionTimeoutMillis: 5000,
      }),
    }),
  });
}
