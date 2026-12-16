// Kişi bazlı ve soru bazlı döküm SQL'i (Faz 4 / 4.7). Yalnız isimli cevaplar (person_id dolu);
// görünürlük ve kapsam özetle aynı. Ad ve birim cevap anındaki birimden.
import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import { kapsamSql } from '../../auth/lib/scope-sql.js';
import type { DokumParcasi } from '../lib/respondent-lines.js';
import { gorunurSql, type KapsamKosulu } from './report-summary.repository.js';

export interface DokumKisisi {
  id: string; // cevap kimliği
  name: string;
  unit: string;
  personType: string;
  waveId: string;
  versionId: string;
  completedAt: string;
}

@Injectable()
export class ReportRespondentsRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async kisiler(dalgalar: string[], k: KapsamKosulu): Promise<DokumKisisi[]> {
    const { rows } = await sql<DokumKisisi>`
      SELECT r.id::text AS id, trim(p.first_name || ' ' || p.last_name) AS name, COALESCE(u.name, '—') AS unit,
             r.person_type AS "personType", r.wave_id::text AS "waveId", r.version_id::text AS "versionId",
             to_char(COALESCE(r.submitted_at, r.submitted_on::timestamptz) AT TIME ZONE 'UTC',
                     'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "completedAt"
        FROM resp.responses r
        JOIN people.persons p ON p.id = r.person_id
        LEFT JOIN org.units u ON u.id = r.unit_id
       WHERE r.wave_id = ANY(${dalgalar}::bigint[]) AND NOT r.is_test AND ${gorunurSql(k.sinir)}
         AND r.privacy_mode = 'named'
         AND ${k.tumu ? sql`TRUE` : kapsamSql(k.scope, 'r.unit_path')}
    `.execute(this.db);
    return rows;
  }

  /** Verilen cevapların soru satırları; metin maskeli, ham için yorum kimliği. */
  async parcalar(
    cevaplar: string[],
  ): Promise<(DokumParcasi & { commentId: string | null })[]> {
    if (!cevaplar.length) return [];
    const { rows } = await sql<DokumParcasi & { commentId: string | null }>`
      SELECT q.lineage_id::text AS lineage, a.response_id::text AS "responseId", o.value AS option,
             m.row_key AS row, COALESCE(a.value_num, a.photo_count)::float AS num, a.value_date::text AS date,
             c.text_masked AS text, c.masked_entities->>'field' AS field, c.id::text AS "commentId"
        FROM resp.answers a
        JOIN survey.questions q ON q.id = a.question_id
        LEFT JOIN survey.question_options o ON o.id = a.option_id
        LEFT JOIN survey.matrix_rows m ON m.id = a.row_id
        LEFT JOIN resp.comments c ON c.id = a.comment_id
       WHERE a.response_id = ANY(${cevaplar}::uuid[])
       ORDER BY a.id
    `.execute(this.db);
    return rows;
  }
}
