// Rapor listesinin SQL'i (Faz 4 / 4.3a, plan K8).
// Raporu kim görür: anketin sahibi (tüm cevaplar) ya da kapsamında davet bulunan kullanıcı
// (yalnız kapsamındaki davet ve cevaplar). Süper yöneticinin kapsamı sınırsız.
// Sayılar kapsamla daraltılmış kümeden hesaplanır; eşik de o küme üzerinde uygulanır (servis).
import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import type { Scope } from '../../auth/lib/scope.js';
import { kapsamSql } from '../../auth/lib/scope-sql.js';
import { raporErisimSql } from '../lib/report-access.js';
import type { ListeSatiri } from '../lib/report-view.js';

export interface ListeSuzgeci {
  /** survey_state değerleri */
  states: string[];
  categoryId: string | null;
  /** ilk gönderimin başlangıcı en çok bu kadar gün önce */
  periodDays: number | null;
}

/** Başlamış gönderim: taslak ve planlı raporda yok. */
const BASLAMIS = sql`('draft', 'scheduled')`;

@Injectable()
export class ReportListRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async list(
    tenantId: string,
    userId: string,
    scope: Scope,
    f: ListeSuzgeci,
  ): Promise<ListeSatiri[]> {
    const sahip = sql`a.owner_id = ${userId}::bigint`;
    const { rows } = await sql<ListeSatiri>`
      WITH a AS (
        SELECT s.id, s.title, s.category_id, s.state::text AS state, s.owner_id,
               -- Bir başlamış gönderim anonimse rapor anonimdir (özetle aynı kural)
               CASE WHEN EXISTS (SELECT 1 FROM dist.waves x
                                  WHERE x.survey_id = s.id AND x.state NOT IN ${BASLAMIS}
                                    AND x.privacy_mode = 'anonymous')
                    THEN 'anonymous'
                    ELSE (SELECT v.definition->'settings'->>'privacy' FROM survey.versions v
                           WHERE v.survey_id = s.id AND v.definition IS NOT NULL
                           ORDER BY v.no DESC LIMIT 1) END AS privacy
          FROM survey.surveys s
         WHERE s.tenant_id = ${tenantId}::bigint AND s.deleted_at IS NULL
           AND s.state::text IN (${sql.join(f.states)})
           AND ${raporErisimSql({ userId, sistem: false }, sql`s.id`)}
           ${f.categoryId ? sql`AND s.category_id = ${f.categoryId}::bigint` : sql``}
      )
      SELECT a.id::text AS id, a.title, a.category_id::text AS category_id, a.state, a.privacy,
             (${sahip}) AS sahip,
             w.start, w.end_at, w.wave_count, w.esikler,
             inv.invited, rs.n, rs.gorunur, rs.son_gun, rs.son_an
        FROM a
        -- Gönderim: otomasyonun her tetiklemesi ayrı gönderim, raporda kural tek kaynak sayılır
        JOIN LATERAL (
          SELECT min(x.opens_at) AS start, max(x.closes_at) AS end_at,
                 count(DISTINCT COALESCE('r' || x.automation_rule_id::text, 'w' || x.id::text))::int AS wave_count,
                 array_agg(x.min_group::int) AS esikler
            FROM dist.waves x
           WHERE x.survey_id = a.id AND x.state NOT IN ${BASLAMIS}
        ) w ON w.wave_count > 0
        CROSS JOIN LATERAL (
          SELECT count(*)::int AS invited
            FROM dist.invitations i JOIN dist.waves x ON x.id = i.wave_id
           WHERE x.survey_id = a.id AND x.state NOT IN ${BASLAMIS}
             AND (${sahip} OR ${kapsamSql(scope, 'i.unit_path_snap')})
        ) inv
        CROSS JOIN LATERAL (
          SELECT count(*)::int AS n, count(r.release_no)::int AS gorunur,
                 (max(r.submitted_on) FILTER (WHERE r.release_no IS NOT NULL))::text AS son_gun,
                 max(r.submitted_at) FILTER (WHERE r.release_no IS NOT NULL) AS son_an
            FROM resp.responses r JOIN dist.waves x ON x.id = r.wave_id
           WHERE x.survey_id = a.id AND NOT r.is_test
             AND (${sahip} OR ${kapsamSql(scope, 'r.unit_path')})
        ) rs
       WHERE (${sahip} OR inv.invited > 0)
         ${f.periodDays ? sql`AND w.start >= now() - make_interval(days => ${f.periodDays}::int)` : sql``}
       ORDER BY w.start DESC NULLS LAST, a.id DESC
    `.execute(this.db);
    return rows;
  }
}
