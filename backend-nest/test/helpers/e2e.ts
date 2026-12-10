// Uçtan uca testlerin ortak kurulum parçaları (18 Kasım 2026, SOLID değerlendirmesi madde 6).
// Önceden her test dosyasında birebir kopyaydılar. Yalnız AYNI olan kopyalar buraya alındı;
// dosyaya özgü farkı olan sürümler (ör. kilit sayacını farklı sıfırlayan) yerinde bırakıldı.
import type { PoolClient } from 'pg';
import type request from 'supertest';

/** Giriş yanıtındaki oturum çerezini "ad=değer" olarak döner. */
export function cerez(res: request.Response): string {
  const basliklar = res.headers['set-cookie'];
  const dizi = Array.isArray(basliklar) ? basliklar : basliklar ? [basliklar] : [];
  const satir = dizi.find((c) => c.startsWith('anket_session='));
  if (!satir) throw new Error('Oturum çerezi yanıtta yok');
  return satir.split(';')[0]!;
}

/**
 * Test kullanıcısını kurar ya da (varsa) giriş yapılabilir hâle getirir: parola, durum,
 * kilit ve "parolanı değiştir" bayrağı sıfırlanır. Kimliğini döner.
 */
export async function kullaniciYaz(
  c: PoolClient,
  tenantId: string,
  parolaOzeti: string,
  email: string,
  ad: string,
  superAdmin: boolean,
): Promise<string> {
  const v = await c.query('SELECT id FROM iam.users WHERE tenant_id=$1 AND lower(email)=lower($2)', [tenantId, email]);
  if (v.rows[0]) {
    await c.query(
      `UPDATE iam.users SET name=$2, password=$3, is_super_admin=$4, status='active',
              deactivated_at=NULL, failed_login_count=0, locked_until=NULL,
              must_change_password=false WHERE id=$1`,
      [v.rows[0].id, ad, parolaOzeti, superAdmin],
    );
    return v.rows[0].id as string;
  }
  const r = await c.query(
    `INSERT INTO iam.users (tenant_id, name, email, password, is_super_admin)
     VALUES ($1,$2,$3,$4,$5) RETURNING id`,
    [tenantId, ad, email, parolaOzeti, superAdmin],
  );
  return r.rows[0].id as string;
}

/** Yetki paketini (rol) kurar ve izinlerini verilen hâle getirir. Kimliğini döner. */
export async function rolYaz(c: PoolClient, tenantId: string, ad: string, izinler: string[]): Promise<string> {
  const rol = (
    await c.query(
      `INSERT INTO iam.roles (tenant_id, name) VALUES ($1,$2)
       ON CONFLICT (tenant_id, name) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [tenantId, ad],
    )
  ).rows[0].id as string;
  await c.query('DELETE FROM iam.role_permissions WHERE role_id=$1', [rol]);
  await c.query(
    `INSERT INTO iam.role_permissions (role_id, permission_id)
     SELECT $1, id FROM iam.permissions WHERE name = ANY($2::text[])`,
    [rol, izinler],
  );
  return rol;
}

/** Test kiracısını kurar (varsa adını günceller) ve kimliğini döner. */
export async function kiraciYaz(c: PoolClient, ad: string, slug: string): Promise<string> {
  return (
    await c.query(
      `INSERT INTO sys.tenants (name, slug) VALUES ($1,$2)
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [ad, slug],
    )
  ).rows[0].id as string;
}

/** İzin kataloğunu `iam.permissions` tablosuna işler (idempotent). */
export async function izinleriYukle(c: PoolClient): Promise<void> {
  const { PERMISSION_CATALOG } = await import('../../src/common/security/permissions.js');
  for (const izin of PERMISSION_CATALOG) {
    await c.query(
      `INSERT INTO iam.permissions (name, module, is_sensitive) VALUES ($1,$2,$3)
       ON CONFLICT (name) DO UPDATE SET module = EXCLUDED.module`,
      [izin.code, izin.group, izin.sensitive],
    );
  }
}
