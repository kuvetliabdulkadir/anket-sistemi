// Süper admin oluşturma / parolasını sıfırlama komutu.
// Panele girebilmek için en az bir kullanıcı gerekiyor; portal kaldırıldığı için kullanıcılar
// artık dışarıdan gelmiyor.
//
// Kullanım:
//   npm run seed:admin -- "ad@ornek.com" "Parola1234" "Abdulkadir Kuvetli"
// Parola verilmezse rastgele üretilip ekrana yazılır. Aynı e-posta ikinci kez verilirse
// kullanıcı yeniden oluşturulmaz, parolası güncellenir.
import { randomBytes } from 'node:crypto';
import { Pool } from 'pg';
import { hashPassword } from '../modules/auth/password.js';

const VARSAYILAN_KIRACI = { name: 'Özbağ', slug: 'ozbag' };

async function main(): Promise<void> {
  const [email, parolaArg, adArg] = process.argv.slice(2);
  if (!email || !email.includes('@')) {
    throw new Error('Kullanım: npm run seed:admin -- <e-posta> [parola] [ad]');
  }

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL tanımlı değil (.env dosyasına bak).');

  // Parola verilmediyse okunabilir ama tahmin edilemez bir tane üret.
  const parola = parolaArg ?? `${randomBytes(9).toString('base64url')}1a`;
  const ad = adArg ?? 'Süper yönetici';

  const pool = new Pool({ connectionString });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Kiracı: yoksa oluştur, varsa ilkini kullan (tek kiracılı kurulum).
    const kiracı = await client.query<{ id: string }>('SELECT id FROM sys.tenants ORDER BY id LIMIT 1');
    let tenantId = kiracı.rows[0]?.id;
    if (!tenantId) {
      const yeni = await client.query<{ id: string }>(
        'INSERT INTO sys.tenants (name, slug) VALUES ($1, $2) RETURNING id',
        [VARSAYILAN_KIRACI.name, VARSAYILAN_KIRACI.slug],
      );
      tenantId = yeni.rows[0]!.id;
      console.log(`Kiracı oluşturuldu: ${VARSAYILAN_KIRACI.name} (id=${tenantId})`);
    }

    const ozet = await hashPassword(parola);

    // Aynı e-posta varsa parolayı güncelle (kiracıda lower(email) tekil).
    const mevcut = await client.query<{ id: string }>(
      'SELECT id FROM iam.users WHERE tenant_id = $1 AND lower(email) = lower($2)',
      [tenantId, email],
    );

    if (mevcut.rows[0]) {
      await client.query(
        `UPDATE iam.users
            SET password = $2, must_change_password = false, password_changed_at = now(),
                failed_login_count = 0, locked_until = NULL,
                is_super_admin = true, status = 'active', deactivated_at = NULL
          WHERE id = $1`,
        [mevcut.rows[0].id, ozet],
      );
      console.log(`Kullanıcı vardı, parolası güncellendi: ${email} (id=${mevcut.rows[0].id})`);
    } else {
      const yeni = await client.query<{ id: string }>(
        `INSERT INTO iam.users (tenant_id, name, email, password, is_super_admin)
         VALUES ($1, $2, $3, $4, true) RETURNING id`,
        [tenantId, ad, email, ozet],
      );
      console.log(`Süper yönetici oluşturuldu: ${email} (id=${yeni.rows[0]!.id})`);
    }

    await client.query('COMMIT');

    if (!parolaArg) {
      console.log('');
      console.log(`  Parola: ${parola}`);
      console.log('  (bu satır bir daha gösterilmez, bir yere kaydet)');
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
