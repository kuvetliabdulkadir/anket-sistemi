// Yönetici kullanıcı davet komutu. Parola ALINMAZ: kullanıcı kendi kurar.
//
// Kullanım:
//   npm run invite:user -- "ad@ornek.com" "Ad Soyad"
//
// Komut bir bağlantı yazdırır; şimdilik bu bağlantıyı kullanıcıya elle iletiyorsun.
// SMTP bağlandığında aynı bağlantı e-postayla gidecek, bu komut yerinde kalacak
// (yöneticinin "bağlantıyı tekrar üret" ihtiyacı için).
import { Pool } from 'pg';
import { buildPasswordLink, createPasswordToken } from '../modules/auth/password-token.js';

async function main(): Promise<void> {
  const [email, adArg] = process.argv.slice(2);
  if (!email || !email.includes('@')) {
    throw new Error('Kullanım: npm run invite:user -- <e-posta> [ad]');
  }
  const ad = adArg ?? email.split('@')[0]!;

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL tanımlı değil (.env dosyasına bak).');
  const panelUrl = process.env.PANEL_URL ?? 'http://localhost:5173';

  const pool = new Pool({ connectionString });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const kiraci = await client.query<{ id: string }>('SELECT id FROM sys.tenants ORDER BY id LIMIT 1');
    const tenantId = kiraci.rows[0]?.id;
    if (!tenantId) throw new Error('Kiracı yok. Önce npm run seed:admin çalıştırın.');

    // Kullanıcı varsa yeniden davet edilir (parolası sıfırlanmaz, yalnız yeni bağlantı).
    const mevcut = await client.query<{ id: string; password: string | null }>(
      'SELECT id, password FROM iam.users WHERE tenant_id = $1 AND lower(email) = lower($2)',
      [tenantId, email],
    );

    let userId: string;
    let yeniKullanici = false;
    if (mevcut.rows[0]) {
      userId = mevcut.rows[0].id;
      console.log(
        mevcut.rows[0].password
          ? `Kullanıcı zaten var ve parolası kurulu: ${email} (yeni bağlantı parolayı değiştirir)`
          : `Kullanıcı zaten var, henüz parola kurmamış: ${email}`,
      );
    } else {
      const yeni = await client.query<{ id: string }>(
        'INSERT INTO iam.users (tenant_id, name, email) VALUES ($1,$2,$3) RETURNING id',
        [tenantId, ad, email],
      );
      userId = yeni.rows[0]!.id;
      yeniKullanici = true;
    }

    // Eski kullanılmamış bağlantılar geçersiz olur: her zaman tek geçerli bağlantı.
    await client.query(
      'UPDATE iam.password_tokens SET used_at = now() WHERE user_id = $1 AND used_at IS NULL',
      [userId],
    );

    const uretilen = createPasswordToken();
    await client.query(
      `INSERT INTO iam.password_tokens (user_id, token_hash, purpose, expires_at)
       VALUES ($1,$2,'invite',$3)`,
      [userId, uretilen.hash, uretilen.expiresAt],
    );

    await client.query('COMMIT');

    console.log(yeniKullanici ? `Kullanıcı oluşturuldu: ${ad} <${email}> (id=${userId})` : '');
    console.log('');
    console.log('  Parola belirleme bağlantısı (24 saat geçerli):');
    console.log(`  ${buildPasswordLink(panelUrl, 'invite', uretilen.token)}`);
    console.log('');
    console.log('  Bu bağlantı bir kez kullanılır ve veritabanında saklanmaz.');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

await main();
