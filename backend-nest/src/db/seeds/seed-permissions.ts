// İzin kataloğunu iam.permissions tablosuna yazar.
// Kodda sabit duran katalog (src/common/security/permissions.ts) ile veritabanını eşitler:
// yeni izinler eklenir, değişen module/is_sensitive güncellenir.
//
// Kullanım: npm run seed:permissions
//
// Katalogda olmayan ama tabloda duran izinler SİLİNMEZ: bir role ya da ek izne bağlı
// olabilirler (FK). Böyleleri listelenir, silme kararı insana bırakılır.
import { Pool } from 'pg';
import { PERMISSION_CATALOG } from '../../common/security/permissions.js';

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL tanımlı değil (.env dosyasına bak).');

  const pool = new Pool({ connectionString });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    let eklenen = 0;
    let guncellenen = 0;

    for (const izin of PERMISSION_CATALOG) {
      // name tekil (permissions_name_key), bu yüzden çakışmada güncelleme yapılır.
      const r = await client.query<{ yeni: boolean }>(
        `INSERT INTO iam.permissions (name, module, is_sensitive)
         VALUES ($1, $2, $3)
         ON CONFLICT (name) DO UPDATE
            SET module = EXCLUDED.module, is_sensitive = EXCLUDED.is_sensitive
         RETURNING (xmax = 0) AS yeni`,
        [izin.code, izin.group, izin.sensitive],
      );
      if (r.rows[0]?.yeni) eklenen++;
      else guncellenen++;
    }

    // Katalogdan çıkmış ama tabloda kalmış izinler.
    const artik = await client.query<{ name: string; kullanim: string }>(
      `SELECT p.name,
              (SELECT count(*) FROM iam.role_permissions rp WHERE rp.permission_id = p.id)
              + (SELECT count(*) FROM iam.special_grants sg WHERE sg.permission_id = p.id) AS kullanim
         FROM iam.permissions p
        WHERE p.name <> ALL($1::text[])`,
      [PERMISSION_CATALOG.map((i) => i.code)],
    );

    await client.query('COMMIT');

    console.log(`İzin kataloğu eşitlendi: ${eklenen} eklendi, ${guncellenen} güncellendi.`);
    const hassas = PERMISSION_CATALOG.filter((i) => i.sensitive).length;
    console.log(`Toplam ${PERMISSION_CATALOG.length} izin, ${hassas} tanesi hassas.`);

    if (artik.rows.length > 0) {
      console.log('');
      console.log('Katalogda olmayan izinler tabloda duruyor (silinmedi):');
      for (const satir of artik.rows) {
        console.log(`  ${satir.name} — ${satir.kullanim} yerde kullanılıyor`);
      }
    }
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

await main();
