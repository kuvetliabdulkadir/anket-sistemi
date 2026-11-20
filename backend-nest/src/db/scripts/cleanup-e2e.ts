// Geliştirme veritabanında biriken e2e deneme kiracılarını siler (Faz 4 / 4.12).
// e2e testleri artık ayrı veritabanında koşar (test-db-guard.ts); eskiden kalanlar bununla gider.
// Deneme kiracısı: slug 'e2e' ya da 'e2e-…'.
//
// Kullanım: npm run db:cleanup-e2e              → yalnız sayar, hiçbir şey silmez
//           npm run db:cleanup-e2e -- --apply   → siler
//
// Nasıl: tek işlemde, tetikleyiciler ve FK denetimi kapalıyken (session_replication_role =
// replica, süper kullanıcı ister). Önce tenant_id'si deneme kiracısı olan satırlar, sonra
// bağlı olduğu satır artık olmayanlar (ör. soruların seçenekleri) boşa düşen kalmayana dek
// silinir. Denetim kaydının "silinemez" tetikleyicisi de bu yüzden çalışmaz: betik yalnız
// geliştirmede ve localhost'ta çalışır.
// Güvenlik: diğer kiracıların herhangi bir tablodaki satır sayısı değişirse her şey geri alınır.
import { Pool, type PoolClient } from 'pg';

const UYGULA = process.argv.includes('--apply');

interface Bag {
  cocuk: string;
  ebeveyn: string;
  cc: string[]; // çocuk kolonları (tırnaklı)
  ec: string[]; // ebeveyn kolonları (tırnaklı)
}

async function kiracili(c: PoolClient): Promise<string[]> {
  const { rows } = await c.query<{ t: string }>(`
    SELECT format('%I.%I', t.table_schema, t.table_name) AS t
      FROM information_schema.tables t
      JOIN information_schema.columns k
        ON k.table_schema = t.table_schema AND k.table_name = t.table_name AND k.column_name = 'tenant_id'
     WHERE t.table_type = 'BASE TABLE' AND NOT (t.table_schema = 'sys' AND t.table_name = 'tenants')
     ORDER BY 1`);
  return rows.map((r) => r.t);
}

async function baglar(c: PoolClient): Promise<Bag[]> {
  const { rows } = await c.query<Bag>(`
    SELECT c.conrelid::regclass::text AS cocuk, c.confrelid::regclass::text AS ebeveyn,
           array_agg(format('%I', ca.attname) ORDER BY k.i) AS cc,
           array_agg(format('%I', pa.attname) ORDER BY k.i) AS ec
      FROM pg_constraint c
      CROSS JOIN LATERAL unnest(c.conkey, c.confkey) WITH ORDINALITY AS k(ck, pk, i)
      JOIN pg_attribute ca ON ca.attrelid = c.conrelid AND ca.attnum = k.ck
      JOIN pg_attribute pa ON pa.attrelid = c.confrelid AND pa.attnum = k.pk
     WHERE c.contype = 'f'
     GROUP BY c.oid, c.conrelid, c.confrelid`);
  return rows;
}

/** Diğer kiracıların tablo başına satır sayısı (silmeden önce ve sonra karşılaştırılır). */
async function digerleri(c: PoolClient, tablolar: string[], ids: string[]) {
  const m = new Map<string, number>();
  for (const t of tablolar) {
    const { rows } = await c.query<{ n: string }>(
      `SELECT count(*) n FROM ${t} WHERE tenant_id IS NULL OR NOT (tenant_id::text = ANY($1::text[]))`,
      [ids],
    );
    m.set(t, Number(rows[0]!.n));
  }
  return m;
}

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL tanımlı değil (.env dosyasına bak).');
  if (process.env.NODE_ENV === 'production')
    throw new Error('Üretimde çalıştırılamaz.');
  if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) {
    throw new Error('Yalnız localhost üzerinde çalışır.');
  }

  const pool = new Pool({ connectionString: url });
  const c = await pool.connect();
  try {
    const db = (await c.query<{ d: string }>('SELECT current_database() d'))
      .rows[0]!.d;
    await c.query('BEGIN');
    await c.query('SET LOCAL session_replication_role = replica');

    const { rows: kiracilar } = await c.query<{ id: string; slug: string }>(
      `SELECT id::text AS id, slug FROM sys.tenants WHERE slug = 'e2e' OR slug LIKE 'e2e-%' ORDER BY id`,
    );
    if (!kiracilar.length) {
      console.log(`${db}: deneme kiracısı yok, silinecek bir şey yok.`);
      await c.query('ROLLBACK');
      return;
    }
    const ids = kiracilar.map((k) => k.id);
    const tablolar = await kiracili(c);
    const once = await digerleri(c, tablolar, ids);

    const silinen = new Map<string, number>();
    const say = (t: string, n: number | null) => {
      if (n) silinen.set(t, (silinen.get(t) ?? 0) + n);
    };

    // 1) Kiracı kolonu olan tablolar, sonra kiracılar
    for (const t of tablolar) {
      say(
        t,
        (
          await c.query(
            `DELETE FROM ${t} WHERE tenant_id::text = ANY($1::text[])`,
            [ids],
          )
        ).rowCount,
      );
    }
    say(
      'sys.tenants',
      (
        await c.query(
          'DELETE FROM sys.tenants WHERE id::text = ANY($1::text[])',
          [ids],
        )
      ).rowCount,
    );

    // 2) Boşa düşenler: bağlı olduğu satır silinmiş olanlar, yeni satır düşmeyene dek
    const fkler = await baglar(c);
    for (let tur = 1; ; tur++) {
      let bu = 0;
      for (const f of fkler) {
        const dolu = f.cc.map((k) => `x.${k} IS NOT NULL`).join(' AND ');
        const esit = f.cc.map((k, i) => `p.${f.ec[i]} = x.${k}`).join(' AND ');
        const n = (
          await c.query(
            `DELETE FROM ${f.cocuk} x WHERE ${dolu} AND NOT EXISTS (SELECT 1 FROM ${f.ebeveyn} p WHERE ${esit})`,
          )
        ).rowCount;
        say(f.cocuk, n);
        bu += n ?? 0;
      }
      if (!bu || tur > 50) break;
    }

    // 3) Diğer kiracılar aynen duruyor mu?
    const sonra = await digerleri(c, tablolar, ids);
    const bozulan = tablolar.filter((t) => once.get(t) !== sonra.get(t));
    if (bozulan.length) {
      throw new Error(
        `Diğer kiracıların satırları değişirdi (${bozulan.join(', ')}); hiçbir şey silinmedi.`,
      );
    }

    console.log(
      `${db}: ${kiracilar.length} deneme kiracısı (${kiracilar.map((k) => k.slug).join(', ')})`,
    );
    for (const [t, n] of [...silinen].sort((a, b) => b[1] - a[1]))
      console.log(`  ${t}: ${n}`);
    const toplam = [...silinen.values()].reduce((a, b) => a + b, 0);

    if (UYGULA) {
      await c.query('COMMIT');
      console.log(
        `Silindi: toplam ${toplam} satır. Diğer kiracılar değişmedi.`,
      );
    } else {
      await c.query('ROLLBACK');
      console.log(
        `Deneme: toplam ${toplam} satır silinecek; hiçbir şey silinmedi. Silmek için: npm run db:cleanup-e2e -- --apply`,
      );
    }
  } catch (e) {
    await c.query('ROLLBACK').catch(() => undefined);
    throw e;
  } finally {
    c.release();
    await pool.end();
  }
}

await main();
