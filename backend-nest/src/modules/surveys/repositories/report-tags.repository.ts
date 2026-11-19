// Rapor etiketlerinin SQL'i (survey.report_tags). Kurallar serviste.
import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import type { DB } from '../../../db/types.generated.js';

export interface ReportTagRow {
  id: string;
  name: string;
  active: boolean;
  /** Bu adı boyut olarak taşıyan YAYINLANMIŞ soru sayısı (taslaklar belgede, sayılmaz). */
  question_count: number;
}

@Injectable()
export class ReportTagsRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  transaction<T>(is: (trx: Kysely<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => is(trx));
  }

  async list(tenantId: string, id?: string): Promise<ReportTagRow[]> {
    const r = await sql<ReportTagRow>`
      SELECT t.id::text AS id, t.name, t.active,
             (SELECT count(*)::int
                FROM survey.questions q
                JOIN survey.versions v ON v.id = q.version_id
                JOIN survey.surveys s ON s.id = v.survey_id
               WHERE s.tenant_id = t.tenant_id AND q.dimension = t.name) AS question_count
        FROM survey.report_tags t
       WHERE t.tenant_id = ${tenantId}
         ${id ? sql`AND t.id = ${id}` : sql``}
       ORDER BY t.active DESC, t.name`.execute(this.db);
    return r.rows;
  }

  /** Editörün seçicisi için aktif etiket adları. */
  async activeNames(tenantId: string): Promise<string[]> {
    const r = await this.db
      .selectFrom('survey.report_tags')
      .select('name')
      .where('tenant_id', '=', tenantId)
      .where('active', '=', true)
      .orderBy('name')
      .execute();
    return r.map((x) => x.name);
  }

  async insert(
    trx: Kysely<DB>,
    tenantId: string,
    name: string,
    userId: string,
  ): Promise<string> {
    const r = await trx
      .insertInto('survey.report_tags')
      .values({ tenant_id: tenantId, name, created_by: userId })
      .returning(sql<string>`id::text`.as('id'))
      .executeTakeFirstOrThrow();
    return r.id;
  }

  async update(
    trx: Kysely<DB>,
    id: string,
    v: { name: string; active: boolean },
  ): Promise<void> {
    await trx
      .updateTable('survey.report_tags')
      .set({ name: v.name, active: v.active, updated_at: sql`now()` })
      .where('id', '=', id)
      .execute();
  }
}
