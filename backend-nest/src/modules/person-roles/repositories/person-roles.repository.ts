// Kişi rollerinin SQL'i (people.roles, people.person_roles).
import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import type { DB } from '../../../db/types.generated.js';

export interface RoleRow {
  id: string;
  code: string;
  name: string;
  is_system: boolean;
  sort: number;
  status: 'active' | 'passive';
  person_count: number;
}

@Injectable()
export class PersonRolesRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  transaction<T>(is: (trx: Kysely<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => is(trx));
  }

  /** Kurumun tüm rolleri, pasifler dahil; sayaç yalnız AKTİF kişileri sayar. */
  async list(tenantId: string): Promise<RoleRow[]> {
    const { rows } = await sql<RoleRow>`
      SELECT r.id::text, r.code, r.name, r.is_system, r.sort, r.status::text AS status,
             (SELECT count(*)::int FROM people.person_roles pr
                JOIN people.persons p ON p.id = pr.person_id
               WHERE pr.role_id = r.id AND p.status = 'active') AS person_count
        FROM people.roles r
       WHERE r.tenant_id = ${tenantId}::bigint
       ORDER BY r.sort, r.name
    `.execute(this.db);

    return rows;
  }

  async byId(tenantId: string, id: string): Promise<RoleRow | null> {
    const { rows } = await sql<RoleRow>`
      SELECT r.id::text, r.code, r.name, r.is_system, r.sort, r.status::text AS status,
             (SELECT count(*)::int FROM people.person_roles pr
                JOIN people.persons p ON p.id = pr.person_id
               WHERE pr.role_id = r.id AND p.status = 'active') AS person_count
        FROM people.roles r
       WHERE r.tenant_id = ${tenantId}::bigint AND r.id = ${id}::bigint
    `.execute(this.db);

    return rows[0] ?? null;
  }

  /** Kod kurumda benzersiz; pasif rol de yer kaplar (kod anlık görüntülerde yaşıyor). */
  async codeTaken(tenantId: string, code: string): Promise<boolean> {
    const { rows } = await sql<{ var_mi: boolean }>`
      SELECT EXISTS (SELECT 1 FROM people.roles
                      WHERE tenant_id = ${tenantId}::bigint AND code = ${code}) AS var_mi
    `.execute(this.db);

    return rows[0]?.var_mi ?? false;
  }

  /** Verilen kodların karşılığı. Tanınmayan kod sonuçta hiç yer almaz. */
  async byCodes(
    tenantId: string,
    codes: readonly string[],
  ): Promise<{ id: string; code: string; status: 'active' | 'passive' }[]> {
    if (codes.length === 0) return [];
    const { rows } = await sql<{ id: string; code: string; status: 'active' | 'passive' }>`
      SELECT id::text, code, status::text AS status FROM people.roles
       WHERE tenant_id = ${tenantId}::bigint AND code = ANY(${[...codes]}::text[])
    `.execute(this.db);

    return rows;
  }

  /** Kişinin rollerini verilen kümeye getirir (eksikleri ekler, fazlaları siler). */
  async setPersonRoles(
    trx: Kysely<DB>,
    personId: string,
    roleIds: readonly string[],
  ): Promise<void> {
    await sql`
      DELETE FROM people.person_roles
       WHERE person_id = ${personId}::bigint
         AND role_id <> ALL(${[...roleIds]}::bigint[])
    `.execute(trx);

    if (roleIds.length === 0) return;
    await sql`
      INSERT INTO people.person_roles (person_id, role_id)
      SELECT ${personId}::bigint, x FROM unnest(${[...roleIds]}::bigint[]) AS x
      ON CONFLICT DO NOTHING
    `.execute(trx);
  }

  /**
   * Verilen kodlardan hangileri bu kişi için GEÇMİŞE geçmiş: davet ya da cevap o rolle
   * etiketlenmiş. Böyle bir rol kişiden çıkarılamaz, yoksa geçmiş rapor kırılımı
   * sahipsiz kalır.
   *
   * Not: iki kolon da Faz 3'e kadar boş (gönderim modülü henüz yok), yani kural bugün
   * hiçbir satırı engellemiyor. Buraya şimdi yazılmasının sebebi, o modül gelince
   * kuralın kendiliğinden yürürlüğe girmesi.
   *
   * Kişi satırı kilitlendikten sonra aynı transaction'da çağrılır (davet yazımı da o satırı
   * kilitler); yoksa araya giren davet görülmeden rol düşebilir.
   */
  async usedCodes(
    trx: Kysely<DB>,
    personId: string,
    codes: readonly string[],
  ): Promise<string[]> {
    if (codes.length === 0) return [];
    const { rows } = await sql<{ code: string }>`
      SELECT DISTINCT kod AS code FROM (
        SELECT person_type AS kod FROM resp.responses WHERE person_id = ${personId}::bigint
        UNION ALL
        SELECT person_type_snap AS kod FROM dist.invitations WHERE person_id = ${personId}::bigint
      ) k
       WHERE kod = ANY(${[...codes]}::text[])
    `.execute(trx);

    return rows.map((r) => r.code);
  }

  /** Kişinin bugünkü rol kodları (db: kilit altında okumak için açık transaction). */
  async personCodes(
    tenantId: string,
    personId: string,
    db: Kysely<DB> = this.db,
  ): Promise<string[]> {
    const { rows } = await sql<{ code: string }>`
      SELECT r.code FROM people.person_roles pr
        JOIN people.roles r ON r.id = pr.role_id
       WHERE pr.person_id = ${personId}::bigint AND r.tenant_id = ${tenantId}::bigint
       ORDER BY r.sort
    `.execute(db);

    return rows.map((r) => r.code);
  }

  async insert(
    trx: Kysely<DB>,
    tenantId: string,
    veri: { code: string; name: string; sort: number },
  ): Promise<string> {
    const { rows } = await sql<{ id: string }>`
      INSERT INTO people.roles (tenant_id, code, name, sort)
      VALUES (${tenantId}::bigint, ${veri.code}, ${veri.name}, ${veri.sort})
      RETURNING id::text
    `.execute(trx);

    return rows[0]!.id;
  }

  /** Kod GÜNCELLENMEZ: anlık görüntülerde saklanan değer kayar. */
  async update(
    trx: Kysely<DB>,
    id: string,
    veri: { name: string; sort: number },
  ): Promise<void> {
    await sql`
      UPDATE people.roles SET name = ${veri.name}, sort = ${veri.sort}
       WHERE id = ${id}::bigint
    `.execute(trx);
  }

  async setStatus(trx: Kysely<DB>, id: string, status: 'active' | 'passive'): Promise<void> {
    await sql`
      UPDATE people.roles SET status = ${status}::sys.record_status
       WHERE id = ${id}::bigint
    `.execute(trx);
  }

  /** Kurumda aktif kalan rol sayısı: son aktif rol pasife alınamaz. */
  async activeCount(tenantId: string): Promise<number> {
    const { rows } = await sql<{ adet: number }>`
      SELECT count(*)::int AS adet FROM people.roles
       WHERE tenant_id = ${tenantId}::bigint AND status = 'active'
    `.execute(this.db);

    return rows[0]?.adet ?? 0;
  }
}
