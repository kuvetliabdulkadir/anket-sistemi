// Anket ve sürüm SQL'i (survey.surveys, survey.versions). Kurallar serviste.
//
// "Açık sürüm": taslak varsa taslak, yoksa en son yayınlanan. Editör bunu açar.
import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import { DATABASE } from '../../db/db.module.js';
import type { Database } from '../../db/kysely.js';
import type { DB } from '../../db/types.generated.js';
import type { SurveyDoc } from './survey-doc.js';

export interface SurveyRow {
  id: string;
  title: string;
  category_id: string | null;
  state: string;
  version_id: string;
  no: number;
  version_state: 'draft' | 'published' | 'retired';
  draft_doc: SurveyDoc | null;
  definition: SurveyDoc | null;
  draft_rev: number;
  updated_at: Date;
}

@Injectable()
export class SurveysRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  transaction<T>(is: (trx: Kysely<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => is(trx));
  }

  /** Kişinin kendi (silinmemiş) anketi ve açık sürümü. Başkasınınki null (K2: "bulunamadı"). */
  async acik(tenantId: string, ownerId: string, id: string, db: Kysely<DB> = this.db): Promise<SurveyRow | null> {
    if (!/^\d+$/.test(id)) return null;
    const r = await sql<SurveyRow>`
      SELECT s.id::text AS id, s.title, s.category_id::text AS category_id, s.state::text AS state,
             v.id::text AS version_id, v.no, v.state::text AS version_state,
             v.draft_doc, v.definition, v.draft_rev, v.updated_at
        FROM survey.surveys s
        JOIN LATERAL (
          SELECT * FROM survey.versions v
           WHERE v.survey_id = s.id
           ORDER BY (v.state = 'draft') DESC, v.no DESC
           LIMIT 1
        ) v ON true
       WHERE s.tenant_id = ${tenantId} AND s.owner_id = ${ownerId} AND s.id = ${id}
         AND s.deleted_at IS NULL`.execute(db);
    return r.rows[0] ?? null;
  }

  /** Kurumun aktif kategorisi mi (anket yalnız aktif kategoriye bağlanır). */
  async aktifKategori(tenantId: string, id: string): Promise<boolean> {
    if (!/^\d+$/.test(id)) return false;
    const r = await this.db
      .selectFrom('survey.categories')
      .select('id')
      .where('tenant_id', '=', tenantId)
      .where('id', '=', id)
      .where('active', '=', true)
      .executeTakeFirst();
    return !!r;
  }

  /** Anketi ve ilk taslak sürümünü (v1) açar. */
  async olustur(
    trx: Kysely<DB>,
    v: { tenantId: string; ownerId: string; title: string; categoryId: string | null; doc: SurveyDoc },
  ): Promise<string> {
    const s = await trx
      .insertInto('survey.surveys')
      .values({ tenant_id: v.tenantId, owner_id: v.ownerId, title: v.title, category_id: v.categoryId })
      .returning(sql<string>`id::text`.as('id'))
      .executeTakeFirstOrThrow();
    await trx
      .insertInto('survey.versions')
      .values({ survey_id: s.id, no: 1, draft_doc: JSON.stringify(v.doc) })
      .execute();
    return s.id;
  }

  /**
   * Taslağı yazar; yalnız sayaç beklenen değerdeyse (eşzamanlı iki pencere). Tek UPDATE
   * olduğu için kontrol ile yazma arasına başka istek giremez. Yazılamadıysa null.
   */
  async taslakYaz(
    trx: Kysely<DB>,
    versionId: string,
    beklenenRev: number,
    doc: SurveyDoc,
  ): Promise<{ draft_rev: number; updated_at: Date } | null> {
    const r = await sql<{ draft_rev: number; updated_at: Date }>`
      UPDATE survey.versions
         SET draft_doc = ${JSON.stringify(doc)}::jsonb, draft_rev = draft_rev + 1, updated_at = now()
       WHERE id = ${versionId} AND state = 'draft' AND draft_rev = ${beklenenRev}
       RETURNING draft_rev, updated_at`.execute(trx);
    return r.rows[0] ?? null;
  }

  async basligiYaz(trx: Kysely<DB>, id: string, title: string, categoryId: string | null): Promise<void> {
    await trx.updateTable('survey.surveys').set({ title, category_id: categoryId }).where('id', '=', id).execute();
  }
}
