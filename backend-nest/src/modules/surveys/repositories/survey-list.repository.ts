// Anketlerim SQL'i (2.7): liste satırları, sürüm geçmişi, arşiv ve yumuşak silme.
// Yalnız kişinin KENDİ, silinmemiş anketleri (sahte API'deki K2).
import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import type { DB } from '../../../db/types.generated.js';
import { fold, KATLA_FROM, KATLA_TO, likeKacir } from '../../../common/text/text.js';

export interface ListRow {
  id: string;
  title: string;
  category_id: string | null;
  state: string;
  created_at: Date;
  no: number;
  updated_at: Date;
  question_count: number;
  privacy: string | null;
  subtitle: string | null;
  threshold: number | null;
  /** Gönderimlerden türetilir (Faz 3 / 3.7): ankette ayrı son gün / plan kolonu yok. */
  has_wave: boolean;
  invited: number;
  completed: number;
  deadline: Date | null;
  scheduled_at: Date | null;
}

export interface ListFilter {
  q?: string;
  privacy?: string;
  categoryId?: string;
  sinceDays?: number;
}

@Injectable()
export class SurveyListRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  transaction<T>(is: (trx: Kysely<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => is(trx));
  }

  /**
   * Satırlar: açık sürümün (taslak varsa taslak, yoksa son yayın) belgesinden soru sayısı ve
   * gizlilik. Durum süzgeci burada YOK: sekme sayıları durum dışındaki süzgeçlerle hesaplanır.
   */
  async satirlar(tenantId: string, ownerId: string, f: ListFilter = {}, id?: string): Promise<ListRow[]> {
    const ara = f.q ? `%${likeKacir(fold(f.q))}%` : null;
    const r = await sql<ListRow>`
      SELECT s.id::text AS id, s.title, s.category_id::text AS category_id, s.state::text AS state,
             s.created_at, v.no, v.updated_at,
             COALESCE((SELECT sum(jsonb_array_length(COALESCE(b->'questions', '[]'::jsonb)))
                         FROM jsonb_array_elements(COALESCE(d.doc->'sections', '[]'::jsonb)) b), 0)::int AS question_count,
             d.doc->'settings'->>'privacy' AS privacy,
             d.doc->>'subtitle' AS subtitle,
             (d.doc->'settings'->>'threshold')::int AS threshold,
             coalesce(g.has_wave, false) AS has_wave, coalesce(g.invited, 0)::int AS invited,
             coalesce(g.completed, 0)::int AS completed, g.deadline, g.scheduled_at
        FROM survey.surveys s
        JOIN LATERAL (
          SELECT * FROM survey.versions v WHERE v.survey_id = s.id
           ORDER BY (v.state = 'draft') DESC, v.no DESC LIMIT 1
        ) v ON true
        CROSS JOIN LATERAL (SELECT CASE WHEN v.state = 'draft' THEN v.draft_doc ELSE v.definition END AS doc) d
        -- Gönderim özeti: başlamış gönderimlerin davetleri; son gün = en geç kapanış;
        -- planlanan = en erken planlı başlangıç (taslak gönderimler sayılmaz)
        LEFT JOIN LATERAL (
          SELECT bool_or(w.state NOT IN ('draft', 'scheduled')) AS has_wave,
                 (SELECT count(*) FROM dist.invitations i JOIN dist.waves x ON x.id = i.wave_id
                   WHERE x.survey_id = s.id AND x.state NOT IN ('draft', 'scheduled')) AS invited,
                 (SELECT count(*) FROM dist.invitations i JOIN dist.waves x ON x.id = i.wave_id
                   WHERE x.survey_id = s.id AND x.state NOT IN ('draft', 'scheduled')
                     AND i.progress_state = 'completed') AS completed,
                 max(w.closes_at) FILTER (WHERE w.state <> 'draft') AS deadline,
                 min(w.opens_at) FILTER (WHERE w.state = 'scheduled') AS scheduled_at
            FROM dist.waves w WHERE w.survey_id = s.id
        ) g ON true
       WHERE s.tenant_id = ${tenantId} AND s.owner_id = ${ownerId} AND s.deleted_at IS NULL
         ${id ? sql`AND s.id = ${id}` : sql``}
         ${ara ? sql`AND translate(lower(s.title), ${KATLA_FROM}, ${KATLA_TO}) LIKE ${ara}` : sql``}
         ${f.privacy ? sql`AND COALESCE(d.doc->'settings'->>'privacy', 'anonymous') = ${f.privacy}` : sql``}
         ${f.categoryId ? sql`AND s.category_id::text = ${f.categoryId}` : sql``}
         ${f.sinceDays ? sql`AND s.created_at >= now() - make_interval(days => ${f.sinceDays})` : sql``}`.execute(this.db);
    return r.rows;
  }

  /** Sürüm geçmişi, yeniden eskiye (taslak sürümde yayın tarihi yok). */
  async surumler(surveyId: string): Promise<{ no: number; published_at: Date | null }[]> {
    const r = await sql<{ no: number; published_at: Date | null }>`
      SELECT no, published_at FROM survey.versions WHERE survey_id = ${surveyId} ORDER BY no DESC`.execute(this.db);
    return r.rows;
  }

  /** Durumu beklenen değerdeyse değiştirir; değiştirdiği anketlerin kimliklerini verir. */
  async durumDegistir(
    trx: Kysely<DB>,
    v: { tenantId: string; ownerId: string; ids: string[]; from: string; to: string },
  ): Promise<string[]> {
    const sayisal = v.ids.filter((x) => /^\d+$/.test(x));
    if (!sayisal.length) return [];
    const r = await sql<{ id: string }>`
      UPDATE survey.surveys
         SET state = ${v.to}::survey.survey_state,
             archived_at = CASE WHEN ${v.to} = 'archived' THEN now() ELSE NULL END
       WHERE tenant_id = ${v.tenantId} AND owner_id = ${v.ownerId} AND deleted_at IS NULL
         AND state = ${v.from}::survey.survey_state AND id = ANY(${sayisal}::bigint[])
       RETURNING id::text AS id`.execute(trx);
    return r.rows.map((x) => x.id);
  }

  /**
   * Yumuşak silme: taslak anket ya da hiç gönderilmemiş "Planlı" anket (taslak dışında gönderimi
   * yok: mesaj gitmemiş, cevap yok). 27 Kasım: planlı gönderimi iptal edilip silinen anket
   * "Planlı"da takılı kalıyordu. Silinince anketin taslak gönderimleri de kaldırılır.
   */
  async sil(trx: Kysely<DB>, tenantId: string, ownerId: string, id: string): Promise<boolean> {
    const r = await sql`
      UPDATE survey.surveys s SET deleted_at = now()
       WHERE s.tenant_id = ${tenantId} AND s.owner_id = ${ownerId} AND s.id = ${id}
         AND s.deleted_at IS NULL
         AND (s.state = 'draft' OR (s.state = 'scheduled' AND NOT EXISTS (
               SELECT 1 FROM dist.waves w WHERE w.survey_id = s.id AND w.state <> 'draft')))`.execute(trx);
    if (Number(r.numAffectedRows ?? 0) === 0) return false;
    await sql`DELETE FROM dist.waves WHERE survey_id = ${id} AND state = 'draft'`.execute(trx);
    return true;
  }
}
