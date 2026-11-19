// Panel kullanıcısının telefonunu yazar: gönderim sihirbazındaki "test SMS'i" bu numaraya gider
// (plan K3). Profil ekranında telefon alanı gelene kadar (Faz 3 / 3.12) geçici yol.
//
// Kullanım:
//   npm run user:phone -- "ad@ornek.com" 05551112233
//   npm run user:phone -- "ad@ornek.com" sil        → telefonu kaldırır
//
// Numara kişilerdeki gibi şifreli yazılır (APP_ENCRYPTION_KEY → 'phone-enc'); açık hali saklanmaz.
import { Pool } from 'pg';
import { encrypt, loadKey } from '../../common/security/crypto.js';
import { deriveKey } from '../../common/security/keys.js';
import { normPhone } from '../../common/text/phone.js';

/** npm'in Windows'ta eklediği '^' kaçışlarını temizler (invite-user.ts ile aynı). */
const temizle = (d: string) => d.replace(/\^/g, '').trim();

async function main(): Promise<void> {
  const [emailArg, telArg] = process.argv.slice(2);
  if (!emailArg?.includes('@') || !telArg) {
    throw new Error('Kullanım: npm run user:phone -- <e-posta> <telefon | sil>');
  }
  const email = temizle(emailArg);
  const sil = temizle(telArg) === 'sil';
  const tel = sil ? null : normPhone(temizle(telArg));
  if (!sil && !tel) throw new Error(`Telefon anlaşılamadı: ${telArg} (ör. 05551112233)`);

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL tanımlı değil (.env dosyasına bak).');
  const anahtar = deriveKey(loadKey(process.env.APP_ENCRYPTION_KEY), 'phone-enc');

  const pool = new Pool({ connectionString });
  try {
    const r = await pool.query(
      `UPDATE iam.users SET phone_enc = $2, phone_last4 = $3
        WHERE lower(email) = lower($1) AND purged_at IS NULL RETURNING id`,
      [email, tel ? encrypt(tel, anahtar) : null, tel ? tel.slice(-4) : null],
    );
    if (!r.rowCount) throw new Error(`Kullanıcı bulunamadı: ${email}`);
    console.log(sil ? `Telefon kaldırıldı: ${email}` : `Telefon yazıldı: ${email} → …${tel!.slice(-4)}`);
  } finally {
    await pool.end();
  }
}

main().catch((e: Error) => {
  console.error(e.message);
  process.exit(1);
});
