// Hazır yetki paketlerini (system-packages.ts) her kiracıya yazar.
//
// Kullanım: npm run seed:packages   (önce seed:permissions çalışmış olmalı)
//
// Tekrar çalıştırılabilir: paket varsa açıklaması ve izinleri tanımdaki hale getirilir.
// Aynı adla kurumun KENDİ açtığı bir paket varsa ona dokunulmaz, uyarı yazılır
// (hazır pakete çevirmek onu düzenlenemez yapardı).
import { Pool, type PoolClient } from 'pg';
import { SYSTEM_PACKAGES } from './system-packages.js';

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL tanımlı değil (.env dosyasına bak).');

  const pool = new Pool({ connectionString });
  const c = await pool.connect();
  try {
    await c.query('BEGIN');

    // İzin kataloğu tohumlanmadıysa paketler boş kalırdı; baştan dur.
    const istenen = [...new Set(SYSTEM_PACKAGES.flatMap((p) => p.permissions))];
    const var_ = await c.query<{ name: string }>(
      'SELECT name FROM iam.permissions WHERE name = ANY($1::text[])',
      [istenen],
    );
    const eksik = istenen.filter((k) => !var_.rows.some((r) => r.name === k));
    if (eksik.length > 0) {
      throw new Error(`İzin tabloda yok: ${eksik.join(', ')}. Önce: npm run seed:permissions`);
    }

    const kiracilar = await c.query<{ id: string }>('SELECT id FROM sys.tenants ORDER BY id');
    if (kiracilar.rows.length === 0) throw new Error('Kiracı yok. Önce: npm run seed:admin -- <e-posta>');

    for (const k of kiracilar.rows) {
      for (const p of SYSTEM_PACKAGES) {
        const sonuc = await paketKur(c, k.id, p.name, p.description, p.permissions);
        console.log(`Kiracı ${k.id} · ${p.name}: ${sonuc}`);
      }
    }

    await c.query('COMMIT');
  } catch (err) {
    await c.query('ROLLBACK');
    throw err;
  } finally {
    c.release();
    await pool.end();
  }
}

/** Hazır paketi ekler ya da günceller. Aynı adlı kurum paketi varsa atlar. */
async function paketKur(
  c: PoolClient,
  tenantId: string,
  ad: string,
  aciklama: string,
  izinler: readonly string[],
): Promise<string> {
  const mevcut = await c.query<{ id: string; is_system: boolean }>(
    'SELECT id, is_system FROM iam.roles WHERE tenant_id = $1 AND name = $2',
    [tenantId, ad],
  );

  let rolId: string;
  let sonuc: string;
  const satir = mevcut.rows[0];
  if (satir && !satir.is_system) {
    return 'ATLANDI — bu adla kurumun kendi paketi var, adını değiştirip yeniden çalıştır';
  } else if (satir) {
    rolId = satir.id;
    await c.query('UPDATE iam.roles SET description = $2 WHERE id = $1', [rolId, aciklama]);
    sonuc = 'güncellendi';
  } else {
    const yeni = await c.query<{ id: string }>(
      `INSERT INTO iam.roles (tenant_id, name, description, is_system)
       VALUES ($1, $2, $3, true) RETURNING id`,
      [tenantId, ad, aciklama],
    );
    rolId = yeni.rows[0]!.id;
    sonuc = 'eklendi';
  }

  // İzinler baştan yazılır: tanımdan çıkan izin pakette kalmasın.
  await c.query('DELETE FROM iam.role_permissions WHERE role_id = $1', [rolId]);
  await c.query(
    `INSERT INTO iam.role_permissions (role_id, permission_id)
     SELECT $1, id FROM iam.permissions WHERE name = ANY($2::text[])`,
    [rolId, izinler],
  );
  return sonuc;
}

await main();
