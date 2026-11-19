// Şablonların SQL'i (survey.templates). Kurallar serviste; burada okuma/yazma.
// Görünürlük: kurumun herkese açık şablonları (is_corporate) + kişinin kendi şablonları (sahibi created_by).
// Sistem şablonları (tenant_id NULL) henüz yok; hazır şablonlar en sona bırakıldı.
import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import type { DB } from '../../../db/types.generated.js';
import type { SurveyDoc } from '../lib/survey-doc.js';

export interface TemplateRow {
  id: string;
  name: string;
  purpose: string | null;
  category_id: string | null;
  suggested_mode: 'anonymous' | 'named';
  owner_id: string | null;
  is_corporate: boolean;
  question_count: number;
  /** Belgedeki ayar (settings.estimatedMinutes); boşsa servis soru sayısından tahmin eder. */
  estimated_minutes: number | null;
}

export interface TemplateDetailRow extends TemplateRow {
  definition: SurveyDoc;
}

/** Listede belgenin tamamı okunmaz; soru sayısı ve süre SQL'de çıkarılır. */
const OZET = sql`
  t.id::text AS id, t.name, t.purpose, t.category_id::text AS category_id,
  t.suggested_mode::text AS suggested_mode, t.created_by::text AS owner_id, t.is_corporate,
  (SELECT coalesce(sum(jsonb_array_length(coalesce(s->'questions', '[]'::jsonb))), 0)::int
     FROM jsonb_array_elements(coalesce(t.definition->'sections', '[]'::jsonb)) s) AS question_count,
  CASE WHEN jsonb_typeof(t.definition->'settings'->'estimatedMinutes') = 'number'
       THEN (t.definition->'settings'->>'estimatedMinutes')::numeric::int END AS estimated_minutes`;

@Injectable()
export class TemplatesRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  transaction<T>(is: (trx: Kysely<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => is(trx));
  }

  /** Kişinin görebildiği şablonlar: önce kurumsallar, sonra son değişene göre. */
  async list(tenantId: string, userId: string): Promise<TemplateRow[]> {
    const r = await sql<TemplateRow>`
      SELECT ${OZET}
        FROM survey.templates t
       WHERE t.tenant_id = ${tenantId} AND (t.is_corporate OR t.created_by = ${userId})
       ORDER BY t.is_corporate DESC, t.updated_at DESC, t.id DESC`.execute(
      this.db,
    );
    return r.rows;
  }

  /** Görünür tek şablon (içerikle). Başkasının kişisel şablonu null: "bulunamadı". */
  async visible(
    tenantId: string,
    userId: string,
    id: string,
  ): Promise<TemplateDetailRow | null> {
    if (!/^\d+$/.test(id)) return null;
    const r = await sql<TemplateDetailRow>`
      SELECT ${OZET}, t.definition
        FROM survey.templates t
       WHERE t.tenant_id = ${tenantId} AND t.id = ${id}
         AND (t.is_corporate OR t.created_by = ${userId})`.execute(this.db);
    return r.rows[0] ?? null;
  }

  /** Aynı kapsamdaki şablon adları (ad tekilliği serviste, Türkçe harf kuralıyla). */
  async names(
    tenantId: string,
    kapsam: { corporate: true } | { ownerId: string },
    exceptId?: string,
  ): Promise<{ id: string; name: string }[]> {
    const r = await sql<{ id: string; name: string }>`
      SELECT t.id::text AS id, t.name
        FROM survey.templates t
       WHERE t.tenant_id = ${tenantId}
         AND ${'corporate' in kapsam ? sql`t.is_corporate` : sql`NOT t.is_corporate AND t.created_by = ${kapsam.ownerId}`}
         ${exceptId ? sql`AND t.id <> ${exceptId}` : sql``}`.execute(this.db);
    return r.rows;
  }

  async insert(
    trx: Kysely<DB>,
    v: {
      tenantId: string;
      userId: string;
      name: string;
      purpose: string;
      categoryId: string | null;
      mode: 'anonymous' | 'named';
      doc: SurveyDoc;
      sourceVersionId: string;
    },
  ): Promise<string> {
    const r = await trx
      .insertInto('survey.templates')
      .values({
        tenant_id: v.tenantId,
        name: v.name,
        purpose: v.purpose,
        category_id: v.categoryId,
        suggested_mode: v.mode,
        definition: JSON.stringify(v.doc),
        source_version_id: v.sourceVersionId,
        created_by: v.userId,
      })
      .returning(sql<string>`id::text`.as('id'))
      .executeTakeFirstOrThrow();
    return r.id;
  }

  async update(
    trx: Kysely<DB>,
    id: string,
    v: { name: string; purpose: string; categoryId: string | null },
  ): Promise<void> {
    await trx
      .updateTable('survey.templates')
      .set({
        name: v.name,
        purpose: v.purpose,
        category_id: v.categoryId,
        updated_at: sql`now()`,
      })
      .where('id', '=', id)
      .execute();
  }

  async remove(trx: Kysely<DB>, id: string): Promise<void> {
    await trx.deleteFrom('survey.templates').where('id', '=', id).execute();
  }

  /** Herkese açık (true) ya da yalnız sahibi (false). */
  async setPublic(trx: Kysely<DB>, id: string, acik: boolean): Promise<void> {
    await trx
      .updateTable('survey.templates')
      .set({ is_corporate: acik, updated_at: sql`now()` })
      .where('id', '=', id)
      .execute();
  }
}
