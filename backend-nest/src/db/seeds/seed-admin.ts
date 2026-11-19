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
import { hashPassword, verifyPassword } from '../../modules/auth/lib/password.js';
import { cmdKacisiniCoz } from './cli-arg.js';

const VARSAYILAN_KIRACI = { name: 'Özbağ', slug: 'ozbag' };

async function main(): Promise<void> {
  // Windows'ta npm argümanlara '^' kaçışı ekliyor ve bu karakter parolanın içinde
  // kalıyordu ("Deneme123!" -> "Deneme123^!"); o yüzden her argüman çözülerek alınır.
  const [emailArg, parolaArgHam, adArg] = process.argv.slice(2);
  const email = emailArg ? cmdKacisiniCoz(emailArg) : emailArg;
  const parolaArg = parolaArgHam ? cmdKacisiniCoz(parolaArgHam) : parolaArgHam;
  if (!email || !email.includes('@')) {
    throw new Error('Kullanım: npm run seed:admin -- <e-posta> [parola] [ad]');
  }

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL tanımlı değil (.env dosyasına bak).');

  // Parola verilmediyse okunabilir ama tahmin edilemez bir tane üret.
  const parola = parolaArg ?? `${randomBytes(9).toString('base64url')}1a`;
  const ad = adArg ? cmdKacisiniCoz(adArg) : 'Süper yönetici';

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

    let userId: string;
    if (mevcut.rows[0]) {
      userId = mevcut.rows[0].id;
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
      userId = yeni.rows[0]!.id;
      console.log(`Süper yönetici oluşturuldu: ${email} (id=${userId})`);
    }

    await client.query('COMMIT');

    // Ne kaydedildiği her zaman gösterilir: kabuk kaynaklı bozulma bir daha
    // sessizce geçmesin. Köşeli parantez, yapışan karakteri gözle görünür kılar.
    console.log('');
    console.log(`  E-posta : [${email}]`);
    console.log(`  Parola  : [${parola}]`);
    if (!parolaArg) console.log('  (parola verilmediği için üretildi, bir yere kaydet)');

    // Son kanıt: yazılan özet gerçekten bu parolayı kabul ediyor mu? Betik
    // "oluşturuldu" deyip giriş çalışmıyorsa sorun burada görünür.
    const kontrol = await client.query<{ password: string | null }>(
      'SELECT password FROM iam.users WHERE id = $1',
      [userId],
    );
    const esledi = await verifyPassword(parola, kontrol.rows[0]?.password ?? null);
    console.log('');
    console.log(`  Giriş için hazır mı: ${esledi ? 'EVET' : 'HAYIR — parola yazılamadı'}`);
    if (!esledi) process.exitCode = 1;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

await main();
