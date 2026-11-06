// Süresi geçmiş ve kapatılmış oturumları siler. Yoksa iam.sessions sonsuza kadar büyür.
//
// Kullanım: npm run db:cleanup-sessions
// Worker süreci (Faz 2) gece bu işi kendisi çağıracak; şimdilik elle veya zamanlanmış
// görevle çalıştırılır.
//
// Kapatılan oturumlar hemen silinmez: "oturumlarım" ekranında ve denetim incelemesinde
// son günlerin kaydı işe yarar. Varsayılan bekleme 7 gün.
import { Pool } from 'pg';

const BEKLEME_GUN = 7;

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL tanımlı değil (.env dosyasına bak).');

  const pool = new Pool({ connectionString });
  try {
    const once = await pool.query<{ n: string }>('SELECT count(*) n FROM iam.sessions');

    const silinen = await pool.query(
      `DELETE FROM iam.sessions
        WHERE (expires_at < now() - ($1 || ' days')::interval)
           OR (revoked_at IS NOT NULL AND revoked_at < now() - ($1 || ' days')::interval)`,
      [BEKLEME_GUN],
    );

    const sonra = await pool.query<{ n: string }>('SELECT count(*) n FROM iam.sessions');
    console.log(
      `Oturum temizliği: ${silinen.rowCount} satır silindi ` +
        `(${once.rows[0]!.n} → ${sonra.rows[0]!.n}); ${BEKLEME_GUN} günden eski olanlar.`,
    );
  } finally {
    await pool.end();
  }
}

await main();
