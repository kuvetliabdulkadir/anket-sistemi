// Yorumlar sekmesinin SQL'i (Faz 4 / 4.6). Görünürlük ve kapsam özetle aynı. Maskeli metin düz,
// asıl metin şifreli (text_ct) durur; şifreli metin yalnız ham açma kapısından sonra okunur.
import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import { kapsamSql } from '../../auth/lib/scope-sql.js';
import {
  METIN_TIPLERI,
  type MetinSorusu,
  type YorumSatiri,
} from '../lib/comments.js';
import { gorunurSql, type KapsamKosulu } from './report-summary.repository.js';

@Injectable()
export class ReportCommentsRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** Seçili sürümlerdeki metin soruları; aynı soru (lineage) tek satır, en yeni sürümden. Anket sırasıyla. */
  async sorular(dalgalar: string[]): Promise<MetinSorusu[]> {
    const { rows } = await sql<MetinSorusu>`
      SELECT id, lineage, text, type, fields FROM (
        SELECT DISTINCT ON (q.lineage_id)
               COALESCE(q.settings->>'id', q.lineage_id::text) AS id, q.lineage_id::text AS lineage,
               q.text, q.type::text AS type,
               CASE WHEN jsonb_typeof(q.settings->'fields') = 'array' THEN q.settings->'fields' ELSE '[]' END AS fields,
               COALESCE(sec.sort, 0) * 1000 + q.sort AS sira
          FROM survey.questions q
          LEFT JOIN survey.sections sec ON sec.id = q.section_id
         WHERE q.version_id IN (SELECT DISTINCT version_id FROM dist.waves WHERE id = ANY(${dalgalar}::bigint[]))
           AND q.type::text = ANY(${METIN_TIPLERI}::text[])
         ORDER BY q.lineage_id, q.version_id DESC
      ) s ORDER BY sira
    `.execute(this.db);
    return rows;
  }

  /** Görünür cevaplardaki metin yorumları ("Diğer" metinleri hariç: onlar seçim sorusunda). */
  async yorumlar(dalgalar: string[], k: KapsamKosulu): Promise<YorumSatiri[]> {
    const { rows } = await sql<YorumSatiri>`
      SELECT c.id::text AS id, q.lineage_id::text AS lineage, r.id::text AS "responseId",
             c.text_masked AS text, c.masked_entities AS entities, r.submitted_on::text AS day,
             to_char(r.submitted_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at,
             r.release_no AS "releaseNo"
        FROM resp.comments c
        JOIN resp.responses r ON r.id = c.response_id
        JOIN survey.questions q ON q.id = c.question_id
       WHERE r.wave_id = ANY(${dalgalar}::bigint[]) AND NOT r.is_test AND ${gorunurSql(k.sinir)}
         AND ${k.tumu ? sql`TRUE` : kapsamSql(k.scope, 'r.unit_path')}
         AND q.type::text = ANY(${METIN_TIPLERI}::text[])
    `.execute(this.db);
    return rows;
  }

  /** Şifreli asıl metinler (yalnız kapıdan sonra). */
  async sifreliler(ids: string[]): Promise<Map<string, Buffer>> {
    if (!ids.length) return new Map();
    const { rows } = await sql<{ id: string; ct: Buffer }>`
      SELECT id::text AS id, text_ct AS ct FROM resp.comments WHERE id = ANY(${ids}::bigint[])
    `.execute(this.db);
    return new Map(rows.map((r) => [r.id, r.ct]));
  }
}
