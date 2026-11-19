// Anket kategorilerinin SQL'i (survey.categories). Kurallar serviste; burada okuma/yazma.
import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import type { DB } from '../../../db/types.generated.js';

export interface CategoryRow {
  id: string;
  name: string;
  color: string;
  active: boolean;
}

/** Ayarlar ekranı için sayaçlı satır. */
export interface CategoryAdminRow extends CategoryRow {
  built_in: boolean;
  survey_count: number;
  template_count: number;
  created_by_name: string | null;
}

@Injectable()
export class CategoriesRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  transaction<T>(is: (trx: Kysely<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => is(trx));
  }

  list(tenantId: string): Promise<CategoryRow[]> {
    return this.db
      .selectFrom('survey.categories')
      .select([sql<string>`id::text`.as('id'), 'name', 'color', 'active'])
      .where('tenant_id', '=', tenantId)
      .orderBy('name')
      .execute();
  }

  /**
   * Sayaçlı liste. "Hazır" kategori: sistem şablonunun (tenant_id NULL) kullandığı kategori;
   * pasife alınamaz ve birleştirilemez, yoksa hazır şablon kategorisiz kalır.
   */
  async adminList(tenantId: string, id?: string): Promise<CategoryAdminRow[]> {
    const r = await sql<CategoryAdminRow>`
      SELECT c.id::text AS id, c.name, c.color, c.active,
             EXISTS (SELECT 1 FROM survey.templates t
                      WHERE t.tenant_id IS NULL AND t.category_id = c.id) AS built_in,
             (SELECT count(*)::int FROM survey.surveys s
               WHERE s.category_id = c.id AND s.deleted_at IS NULL) AS survey_count,
             (SELECT count(*)::int FROM survey.templates t
               WHERE t.category_id = c.id) AS template_count,
             u.name AS created_by_name
        FROM survey.categories c
        LEFT JOIN iam.users u ON u.id = c.created_by
       WHERE c.tenant_id = ${tenantId}
         ${id ? sql`AND c.id = ${id}` : sql``}
       ORDER BY c.name`.execute(this.db);
    return r.rows;
  }

  async byId(tenantId: string, id: string): Promise<CategoryRow | null> {
    if (!/^\d+$/.test(id)) return null;
    const r = await this.db
      .selectFrom('survey.categories')
      .select([sql<string>`id::text`.as('id'), 'name', 'color', 'active'])
      .where('tenant_id', '=', tenantId)
      .where('id', '=', id)
      .executeTakeFirst();
    return r ?? null;
  }

  async insert(
    trx: Kysely<DB>,
    tenantId: string,
    v: { name: string; color: string; userId: string },
  ): Promise<string> {
    const r = await trx
      .insertInto('survey.categories')
      .values({
        tenant_id: tenantId,
        name: v.name,
        color: v.color,
        created_by: v.userId,
      })
      .returning(sql<string>`id::text`.as('id'))
      .executeTakeFirstOrThrow();
    return r.id;
  }

  async update(
    trx: Kysely<DB>,
    id: string,
    v: { name: string; color: string },
  ): Promise<void> {
    await trx
      .updateTable('survey.categories')
      .set(v)
      .where('id', '=', id)
      .execute();
  }

  async setActive(trx: Kysely<DB>, id: string, active: boolean): Promise<void> {
    await trx
      .updateTable('survey.categories')
      .set({ active })
      .where('id', '=', id)
      .execute();
  }

  /** Anket ve kurum şablonlarını hedef kategoriye taşır; taşınan sayıyı verir. */
  async moveAll(
    trx: Kysely<DB>,
    tenantId: string,
    fromId: string,
    toId: string,
  ): Promise<number> {
    const a = await trx
      .updateTable('survey.surveys')
      .set({ category_id: toId })
      .where('tenant_id', '=', tenantId)
      .where('category_id', '=', fromId)
      .where('deleted_at', 'is', null)
      .executeTakeFirst();
    const t = await trx
      .updateTable('survey.templates')
      .set({ category_id: toId })
      .where('tenant_id', '=', tenantId)
      .where('category_id', '=', fromId)
      .executeTakeFirst();
    return Number(a.numUpdatedRows) + Number(t.numUpdatedRows);
  }
}
