// PostgreSQL bağlantı havuzu ve Kysely örneği.
// Sorgular burada değil, her modülün *.repository.ts dosyasında yazılır.
import { Logger } from '@nestjs/common';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { Client, Pool } from 'pg';
import { databaseScope } from './tenant-context.js';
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

  // Kapsam fiziksel PostgreSQL oturumuna aittir. Bu ayarı yalnız burada değiştir.
  // Yeni bağlantıda ve her kapsam geçişinde ilk sorgudan ve BEGIN'den önce ayarla.
  const scopes = new WeakMap<Client, string>();
  const dialect = new PostgresDialect({
    pool: {
      Client,
      options: pool.options,
      end: () => pool.end(),
      async connect() {
        const client = await pool.connect();
        try {
          const scope = databaseScope();
          if (scopes.get(client) !== scope) {
            await client.query("SELECT set_config('anket.tenant', $1, false)", [scope]);
            scopes.set(client, scope);
          }
          return client;
        } catch (error) {
          client.release(true);
          throw error;
        }
      },
    },
  });
  const db = new Kysely<DB>({ dialect });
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
