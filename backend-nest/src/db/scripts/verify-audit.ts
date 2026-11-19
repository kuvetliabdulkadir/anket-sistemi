// Denetim kaydı zincirini doğrular. Hiçbir şey YAZMAZ, yalnız okur.
//
// Kullanım: npm run audit:verify
//
// Her satır için iki şeye bakılır:
//   1. Bağlantı: satırın prev_hash'i bir önceki satırın hash'ine eşit mi (araya satır
//      eklenmiş ya da satır silinmiş mi).
//   2. Özet: hash, satırın alanlarından yeniden hesaplanan değere eşit mi (satırın
//      içeriği sonradan değiştirilmiş mi).
// Özet kuralı audit.service.ts ile AYNI olmak zorunda (alan sırası + siraliJson).
//
// Not: meta anahtarlarının sıralanması sonradan eklendi. Ondan önce yazılmış ve meta'sında
// birden fazla anahtar olan eski satırların özeti bu kuralla tutmayabilir; bağlantıları
// yine doğrulanır.
import { createHash } from 'node:crypto';
import { Pool } from 'pg';
import { siraliJson } from '../../audit/audit.service.js';

const PARTI = 1000;

interface Satir {
  id: string;
  actor_id: string | null;
  action: string;
  subject_type: string | null;
  subject_id: string | null;
  meta: unknown;
  ip: string | null;
  created_at: Date;
  prev_hash: Buffer | null;
  hash: Buffer;
}

function esit(a: Buffer | null, b: Buffer | null): boolean {
  if (a == null || b == null) return a == null && b == null;
  return a.equals(b);
}

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL tanımlı değil (.env dosyasına bak).');

  const pool = new Pool({ connectionString });
  let sorunlu = false;
  try {
    const kiracilar = await pool.query<{ tenant_id: string }>(
      'SELECT DISTINCT tenant_id::text AS tenant_id FROM audit.log ORDER BY 1',
    );

    for (const { tenant_id: tenantId } of kiracilar.rows) {
      let onceki: Buffer | null = null;
      let sonId = '0';
      let toplam = 0;
      const kopuk: string[] = [];
      const bozuk: string[] = [];

      for (;;) {
        const { rows } = await pool.query<Satir>(
          `SELECT l.id::text AS id, l.actor_id::text AS actor_id, action, subject_type, subject_id,
                  meta, host(ip) AS ip, created_at, prev_hash, hash
             FROM audit.log l
            WHERE l.tenant_id = $1::bigint AND l.id > $2::bigint
            ORDER BY l.id
            LIMIT ${PARTI}`,
          [tenantId, sonId],
        );
        if (rows.length === 0) break;

        for (const s of rows) {
          if (!esit(s.prev_hash, onceki)) kopuk.push(s.id);

          const govde = JSON.stringify([
            tenantId,
            s.actor_id,
            s.action,
            s.subject_type,
            s.subject_id,
            siraliJson(s.meta ?? null),
            s.ip,
            s.created_at.toISOString(),
          ]);
          const beklenen = createHash('sha256')
            .update(s.prev_hash ?? Buffer.alloc(0))
            .update(govde, 'utf8')
            .digest();
          if (!beklenen.equals(s.hash)) bozuk.push(s.id);

          onceki = s.hash;
          sonId = s.id;
          toplam++;
        }
      }

      const temiz = kopuk.length === 0 && bozuk.length === 0;
      if (!temiz) sorunlu = true;
      console.log(
        `Kiracı ${tenantId}: ${toplam} satır — ` +
          (temiz
            ? 'zincir sağlam.'
            : `bağlantısı kopuk ${kopuk.length}, özeti tutmayan ${bozuk.length}.`),
      );
      if (kopuk.length) console.log(`  Kopuk bağlantı (ilk 10 id): ${kopuk.slice(0, 10).join(', ')}`);
      if (bozuk.length) console.log(`  Özeti tutmayan (ilk 10 id): ${bozuk.slice(0, 10).join(', ')}`);
    }
  } finally {
    await pool.end();
  }

  if (sorunlu) process.exitCode = 1;
}

await main();
