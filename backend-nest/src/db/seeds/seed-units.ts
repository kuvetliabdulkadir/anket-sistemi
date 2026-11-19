// Birim türleri ve kök birim tohumu.
//
// Neden gerekiyor: /api/units uçları her birimin bir üstü olduğunu varsayar (arayüzdeki
// "Birim ekle" formu üst birim seçtiriyor), bu yüzden kurumun kökü API'den eklenemez.
// Boş bir veritabanında Birimler ekranı bu komut çalıştırılana kadar boş görünür.
//
// Kullanım:
//   npm run seed:units -- "Özbağ Kuyumculuk" OZB
// Ad verilmezse kiracının adı kullanılır. Komut tekrar çalıştırılabilir: var olan tür ve
// kök birim yeniden oluşturulmaz, eksik olanlar eklenir.
import { Pool } from 'pg';

/**
 * Başlangıç türleri. Kodlar (company, building…) dış bütünleşmelerin tutunduğu değerdir
 * ve değişmez; ad ve ikon panelden düzenlenebilir. Liste arayüzdeki tanıtım verisiyle
 * aynı tutuldu (frontend/packages/api/src/mock/data/org.ts).
 */
const TURLER = [
  { code: 'company', name: 'Şirket', icon: 'briefcase', isDealer: false },
  { code: 'building', name: 'Bina', icon: 'building', isDealer: false },
  { code: 'plant', name: 'Tesis', icon: 'factory', isDealer: false },
  { code: 'department', name: 'Departman', icon: 'folder', isDealer: false },
  { code: 'region', name: 'Bölge', icon: 'map', isDealer: false },
  { code: 'dealer', name: 'Bayi', icon: 'store', isDealer: true },
];

async function main(): Promise<void> {
  const [adArg, kodArg] = process.argv.slice(2);

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL tanımlı değil (.env dosyasına bak).');

  const pool = new Pool({ connectionString });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Tek kiracılı kurulum: ilk kiracı kullanılır. Yoksa önce seed:admin çalışmalı.
    const kiraci = await client.query<{ id: string; name: string }>(
      'SELECT id, name FROM sys.tenants ORDER BY id LIMIT 1',
    );
    const tenant = kiraci.rows[0];
    if (!tenant) {
      throw new Error('Kiracı yok. Önce: npm run seed:admin -- <e-posta>');
    }

    // 1) Türler. Kod tekil olduğu için çakışma sessizce atlanır; eldeki ad korunur.
    for (const t of TURLER) {
      await client.query(
        `INSERT INTO org.unit_types (tenant_id, code, name, is_dealer, icon)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (tenant_id, code) DO NOTHING`,
        [tenant.id, t.code, t.name, t.isDealer, t.icon],
      );
    }
    console.log(`${TURLER.length} birim türü hazır.`);

    // 2) Kök birim. Zaten varsa dokunulmaz — ağacın tepesi elle değiştirilmemeli.
    const mevcutKok = await client.query<{ id: string; name: string }>(
      `SELECT id, name FROM org.units WHERE tenant_id = $1 AND parent_id IS NULL ORDER BY id LIMIT 1`,
      [tenant.id],
    );

    if (mevcutKok.rows[0]) {
      console.log(`Kök birim zaten var: ${mevcutKok.rows[0].name} (id=${mevcutKok.rows[0].id})`);
    } else {
      const sirketTuru = await client.query<{ id: string }>(
        `SELECT id FROM org.unit_types WHERE tenant_id = $1 AND code = 'company'`,
        [tenant.id],
      );
      const ad = adArg ?? tenant.name;
      const kod = kodArg ?? null;

      // path id'yi içerdiği için iki aşamalı: satır eklenir, dönen id ile yol yazılır
      // (units.repository.insertUnit ile aynı yöntem).
      const eklenen = await client.query<{ id: string }>(
        `INSERT INTO org.units (tenant_id, parent_id, type_id, name, code, path, depth)
         VALUES ($1, NULL, $2, $3, $4, 'tmp'::ltree, 0) RETURNING id`,
        [tenant.id, sirketTuru.rows[0]!.id, ad, kod],
      );
      const id = eklenen.rows[0]!.id;

      await client.query(`UPDATE org.units SET path = $2::ltree, depth = 0 WHERE id = $1`, [
        id,
        `u${id}`,
      ]);

      // Geçmişin ilk dilimi: birim kartı boş liste göstermesin.
      await client.query(
        `INSERT INTO org.unit_history (unit_id, name, parent_id, path, valid_from, note)
         VALUES ($1, $2, NULL, $3::ltree, now(), 'Birim oluşturuldu')`,
        [id, ad, `u${id}`],
      );

      console.log(`Kök birim oluşturuldu: ${ad} (id=${id}, path=u${id})`);
    }

    await client.query('COMMIT');
    console.log('');
    console.log('  Panelde Birimler ekranını açıp alt birim ekleyebilirsin.');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

await main();
