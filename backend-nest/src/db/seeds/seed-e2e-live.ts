// Panelin gerçek backend'le çalışan Playwright testleri (frontend/e2e-live) için test verisi.
// YALNIZ test veritabanında çalışır (adı _test ile biten, localhost): başka veritabanında durur.
//
// Kurduğu: 'e2e-live' kurumu, bir birim, bir kişi, süper yönetici ve izinsiz kullanıcı.
// Her çalıştırmada aynı satırlar sıfırlanır (parola, kilit, 2FA); veritabanı şişmez.
// Kullanım: frontend/playwright.live.config.ts kendisi çağırır.
import { Pool } from 'pg';
import { hashPassword } from '../../modules/auth/lib/password.js';
import { testVeritabani } from '../scripts/test-db-guard.js';

const CANLI = {
  admin: 'e2e-live-admin@ozbag.local',
  izinsiz: 'e2e-live-izinsiz@ozbag.local',
  parola: 'E2eCanli12345',
  kisi: { ad: 'Canlı', soyad: 'Denemeci', ref: 'LIVE-1' },
};

async function main(): Promise<void> {
  testVeritabani(process.env.DATABASE_URL);
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const kurum = (
      await c.query<{ id: string }>(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Canlı','e2e-live')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id::text AS id`,
      )
    ).rows[0]!.id;
    const tur = (
      await c.query<{ id: string }>(
        `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-live','Bölge','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id::text AS id`,
        [kurum],
      )
    ).rows[0]!.id;
    const birim = (
      await c.query<{ id: string }>(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,$2,'Canlı Merkez','e2e-live-merkez','e2e_live_merkez'::ltree,0,NULL)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = 'Canlı Merkez', status = 'active', deactivated_at = NULL
         RETURNING id::text AS id`,
        [kurum, tur],
      )
    ).rows[0]!.id;

    const { ad, soyad, ref } = CANLI.kisi;
    const kisi = await c.query(
      `UPDATE people.persons SET first_name = $3, last_name = $4, unit_id = $5, status = 'active', deactivated_at = NULL
        WHERE tenant_id = $1 AND external_ref = $2`,
      [kurum, ref, ad, soyad, birim],
    );
    if (!kisi.rowCount)
      await c.query(
        `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id, external_ref)
         VALUES ($1,$2,$3,$4,$5)`,
        [kurum, ad, soyad, birim, ref],
      );

    const ozet = await hashPassword(CANLI.parola);
    for (const [email, isim, superAdmin] of [
      [CANLI.admin, 'Canlı Yönetici', true],
      [CANLI.izinsiz, 'Canlı İzinsiz', false],
    ] as const) {
      const v = await c.query<{ id: string }>(
        'SELECT id::text AS id FROM iam.users WHERE tenant_id = $1 AND lower(email) = lower($2)',
        [kurum, email],
      );
      const id =
        v.rows[0]?.id ??
        (
          await c.query<{ id: string }>(
            `INSERT INTO iam.users (tenant_id, name, email, password, is_super_admin)
             VALUES ($1,$2,$3,$4,$5) RETURNING id::text AS id`,
            [kurum, isim, email, ozet, superAdmin],
          )
        ).rows[0]!.id;
      await c.query(
        `UPDATE iam.users SET name = $2, password = $3, is_super_admin = $4, status = 'active',
                deactivated_at = NULL, failed_login_count = 0, locked_until = NULL, must_change_password = false
          WHERE id = $1`,
        [id, isim, ozet, superAdmin],
      );
      await c.query('DELETE FROM iam.totp_recovery_codes WHERE user_id = $1', [id]);
      await c.query('DELETE FROM iam.user_totp WHERE user_id = $1', [id]);
    }
    await c.query('COMMIT');
    console.log('e2e-live test verisi hazır.');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
    await pool.end();
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
