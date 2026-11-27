// Göç 053 sonrası BİR KEZ: e-postası olup kör indeksi (email_bidx) boş kişilere indeksi yazar.
// Kör indeks anahtarla hesaplandığı için göç bunu SQL'de yapamaz. Yeni / düzenlenen kişide
// uygulama zaten yazıyor; bu betik yalnız eski kayıtlar için. Tekrar çalıştırmak zararsız.
//
// Kullanım: npm run db:backfill-email-bidx
import { Pool } from 'pg';
import { decrypt, loadKey } from '../../common/security/crypto.js';
import { blindIndex, deriveKey } from '../../common/security/keys.js';

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString)
    throw new Error('DATABASE_URL tanımlı değil (.env dosyasına bak).');
  const ana = loadKey(process.env.APP_ENCRYPTION_KEY);
  // people-crypto.service.ts ile aynı alt anahtarlar
  const enc = deriveKey(ana, 'phone-enc');
  const bidx = deriveKey(ana, 'email-bidx');

  const pool = new Pool({ connectionString });
  let yazilan = 0;
  let bozuk = 0;
  try {
    const { rows } = await pool.query<{ id: string; email_enc: Buffer }>(
      `SELECT id::text AS id, email_enc FROM people.persons
        WHERE email_enc IS NOT NULL AND email_bidx IS NULL AND purged_at IS NULL`,
    );
    for (const r of rows) {
      let email: string;
      try {
        email = decrypt(r.email_enc, enc);
      } catch {
        bozuk++; // başka anahtarla yazılmış / bozuk kayıt: atlanır
        continue;
      }
      await pool.query(
        'UPDATE people.persons SET email_bidx = $2 WHERE id = $1',
        [r.id, blindIndex(email.trim().toLowerCase(), bidx)],
      );
      yazilan++;
    }
    console.log(
      `E-posta kör indeksi yazıldı: ${yazilan} kişi` +
        (bozuk ? ` (çözülemeyen ${bozuk} kayıt atlandı)` : ''),
    );
  } finally {
    await pool.end();
  }
}

main().catch((e: Error) => {
  console.error(e.message);
  process.exit(1);
});
