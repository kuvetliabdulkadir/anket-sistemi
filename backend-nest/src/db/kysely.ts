// PostgreSQL bağlantı havuzu ve Kysely örneği.
// Sorgular burada değil, her modülün *.repository.ts dosyasında yazılır.
import { Logger } from '@nestjs/common';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { Pool } from 'pg';
import type { DB } from './types.generated.js';

export type Database = Kysely<DB>;

export async function createDatabase(connectionString: string, poolMax = 10, poolWarmup = 0): Promise<Database> {
  if (!Number.isInteger(poolWarmup) || poolWarmup < 0 || (poolWarmup > 0 && !(poolWarmup <= poolMax))) {
    throw new Error('DB_POOL_WARMUP 0 veya DB_POOL_MAX değerini aşmayan pozitif bir tam sayı olmalı.');
  }

  const pool = new Pool({
    connectionString,
    max: poolMax,
    min: poolWarmup,
    // Bağlantı kurulamazsa sonsuza kadar beklemesin.
    connectionTimeoutMillis: 5000,
    // Takılan sorgu veya açık kalan işlem bağlantıyı süresiz tutmasın.
    statement_timeout: 120_000,
    idle_in_transaction_session_timeout: 60_000,
  });
  // Boştaki bağlantı koparsa (DB yeniden başladı vb.) süreç çökmesin, yalnız günlüğe yazılsın.
  pool.on('error', (error) => Logger.error(error.message, error.stack, 'PostgresPool'));

  const db = new Kysely<DB>({ dialect: new PostgresDialect({ pool }) });
  if (poolWarmup === 0) return db;
  let releaseAll!: () => void;
  const release = new Promise<void>((resolve) => { releaseAll = resolve; });
  let ready = 0;
  const connections = Array.from({ length: poolWarmup }, () =>
    db.connection().execute(async (connection) => {
      await sql`SELECT 1`.execute(connection);
      // Erken dönen bağlantılar diğer ısıtma isteklerine verilmesin.
      if (++ready === poolWarmup) releaseAll();
      await release;
    }),
  );
  try {
    await Promise.all(connections);
  } catch (error) {
    releaseAll();
    await Promise.allSettled(connections);
    await db.destroy();
    throw error;
  }

  return db;
}
