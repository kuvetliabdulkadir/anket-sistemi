// Rol paketlerinin SQL'i. Paket = iam.roles; paketin izinleri = iam.role_permissions.
//
// "Hazır paket" (is_system) düzenlenemez, yalnız kopyalanabilir — kural serviste.
// Kullanıcı sayısı atamalardan (iam.role_assignments) sayılır; aynı kullanıcının aynı
// pakette birden fazla ataması olabilir (farklı birimler), bu yüzden DISTINCT.
import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import type { DB } from '../../../db/types.generated.js';

/** Paket satırı: izin kodları ve kullanıcı sayısı tek sorguda toplanır. */
export interface PackageRow {
  id: string;
  name: string;
  description: string;
  is_system: boolean;
  permissions: string[] | null;
  user_count: number;
}

@Injectable()
export class PackagesRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  transaction<T>(is: (trx: Kysely<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => is(trx));
  }

  /** Kurumun aktif paketleri. Pasife alınanlar (süre dolunca silinecekler) gizlenir. */
  async list(tenantId: string): Promise<PackageRow[]> {
    const { rows } = await sql<PackageRow>`
      SELECT r.id::text AS id, r.name, r.description, r.is_system,
             (SELECT array_agg(p.name ORDER BY p.name)
                FROM iam.role_permissions rp
                JOIN iam.permissions p ON p.id = rp.permission_id
               WHERE rp.role_id = r.id) AS permissions,
             (SELECT count(DISTINCT ra.user_id)
                FROM iam.role_assignments ra
               WHERE ra.role_id = r.id)::int AS user_count
        FROM iam.roles r
       WHERE r.tenant_id = ${tenantId}::bigint AND r.status = 'active'
       ORDER BY r.is_system DESC, r.name
    `.execute(this.db);

    return rows;
  }

  async byId(tenantId: string, id: string): Promise<PackageRow | null> {
    const hepsi = await this.list(tenantId);
    return hepsi.find((p) => p.id === id) ?? null;
  }

  /** Ad kurumda tekil (şemadaki UNIQUE); çakışmayı servis 409'a çevirir. */
  async insert(
    trx: Kysely<DB>,
    tenantId: string,
    veri: { name: string; description: string },
  ): Promise<string> {
    const { rows } = await sql<{ id: string }>`
      INSERT INTO iam.roles (tenant_id, name, description)
      VALUES (${tenantId}::bigint, ${veri.name}, ${veri.description})
      RETURNING id::text AS id
    `.execute(trx);

    return rows[0]!.id;
  }

  async rename(
    trx: Kysely<DB>,
    id: string,
    veri: { name: string; description: string },
  ): Promise<void> {
    await sql`
      UPDATE iam.roles SET name = ${veri.name}, description = ${veri.description}
       WHERE id = ${id}::bigint
    `.execute(trx);
  }

  /**
   * Paketin izinlerini verilen listeye eşitler. Silip yeniden yazmak yerine fark
   * uygulanır: paketin izni değişince onu kullanan herkesin yetkisi değişiyor, bu
   * yüzden gereksiz satır hareketi yaratmıyoruz.
   */
  async setPermissions(trx: Kysely<DB>, roleId: string, kodlar: readonly string[]): Promise<void> {
    await sql`
      DELETE FROM iam.role_permissions rp
       USING iam.permissions p
       WHERE rp.permission_id = p.id
         AND rp.role_id = ${roleId}::bigint
         AND NOT (p.name = ANY(${[...kodlar]}::text[]))
    `.execute(trx);

    if (kodlar.length === 0) return;

    await sql`
      INSERT INTO iam.role_permissions (role_id, permission_id)
      SELECT ${roleId}::bigint, p.id
        FROM iam.permissions p
       WHERE p.name = ANY(${[...kodlar]}::text[])
      ON CONFLICT (role_id, permission_id) DO NOTHING
    `.execute(trx);
  }

  /** Kopyalamada kullanılacak boş ad: "Satış Müdürü (kopya)", varsa "(kopya 2)"… */
  async freeName(tenantId: string, taban: string): Promise<string> {
    const { rows } = await sql<{ name: string }>`
      SELECT name FROM iam.roles WHERE tenant_id = ${tenantId}::bigint
    `.execute(this.db);

    const kullanilan = new Set(rows.map((r) => r.name));
    const ilk = `${taban} (kopya)`;
    if (!kullanilan.has(ilk)) return ilk;

    for (let n = 2; n < 100; n += 1) {
      const ad = `${taban} (kopya ${n})`;
      if (!kullanilan.has(ad)) return ad;
    }
    return `${taban} (kopya ${Date.now()})`;
  }
}
