// Pano SQL'i (Faz 4 / 4.10, K13). Anket kümesi raporlarla aynı (K8): sahibi olduğu anketler ya da
// (rapor görme izniyle) kapsamında daveti bulunan anketler. İzin yoksa servis boş kapsam verir →
// yalnız kendi anketleri. Sayılar kapsamla daraltılmış davetlerden; test gönderimi sayılmaz.
import { Inject, Injectable } from '@nestjs/common';
import { sql, type RawBuilder } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import type { Scope } from '../../auth/lib/scope.js';
import { kapsamSql } from '../../auth/lib/scope-sql.js';

export interface Bakan {
  tenantId: string;
  userId: string;
  scope: Scope;
}

export interface DalgaSayisi {
  id: string;
  surveyId: string;
  surveyTitle: string;
  opensAt: Date;
  automation: boolean;
  sent: number;
  completed: number;
  delivered: number;
  failed: number;
}

const BASLAMIS = sql`('draft', 'scheduled')`;

/** Gönderim bu kişinin pano kümesinde mi; davet sayımı da aynı koşulla daraltılır. */
const sahip = (b: Bakan, anket: RawBuilder<unknown>) =>
  sql`EXISTS (SELECT 1 FROM survey.surveys s WHERE s.id = ${anket} AND s.owner_id = ${b.userId}::bigint)`;

@Injectable()
export class DashboardRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /**
   * Başlamış gönderimler ve kapsamlı sayıları, [from, to] içinde açılanlar. `yalniz`: tek anket
   * ya da yalnız otomasyon gönderimleri.
   */
  async dalgalar(
    b: Bakan,
    from: Date,
    to: Date,
    yalniz: { surveyId?: string; automation?: boolean } = {},
  ): Promise<DalgaSayisi[]> {
    const ki = sql`(${sahip(b, sql`x.survey_id`)} OR ${kapsamSql(b.scope, 'i.unit_path_snap')})`;
    const { rows } = await sql<DalgaSayisi>`
      SELECT x.id::text AS id, x.survey_id::text AS "surveyId", s.title AS "surveyTitle", x.opens_at AS "opensAt",
             (x.automation_rule_id IS NOT NULL) AS automation, c.sent, c.completed, c.delivered, c.failed
        FROM dist.waves x
        JOIN survey.surveys s ON s.id = x.survey_id AND s.deleted_at IS NULL
        CROSS JOIN LATERAL (
          SELECT count(*)::int AS sent,
                 count(*) FILTER (WHERE i.progress_state = 'completed')::int AS completed,
                 count(*) FILTER (WHERE EXISTS (SELECT 1 FROM dist.messages m WHERE m.invitation_id = i.id
                                   AND m.kind = 'invite' AND m.state IN ('delivered', 'read')))::int AS delivered,
                 count(*) FILTER (WHERE EXISTS (SELECT 1 FROM dist.messages m WHERE m.invitation_id = i.id
                                   AND m.kind = 'invite' AND m.state = 'failed')
                                  AND NOT EXISTS (SELECT 1 FROM dist.messages m WHERE m.invitation_id = i.id
                                   AND m.kind = 'invite' AND m.state IN ('delivered', 'read')))::int AS failed
            FROM dist.invitations i WHERE i.wave_id = x.id AND ${ki}
        ) c
       WHERE x.tenant_id = ${b.tenantId}::bigint AND NOT x.is_test AND x.state NOT IN ${BASLAMIS}
         AND x.opens_at >= ${from} AND x.opens_at <= ${to}
         AND (${sahip(b, sql`x.survey_id`)} OR c.sent > 0)
         ${yalniz.surveyId ? sql`AND x.survey_id = ${yalniz.surveyId}::bigint` : sql``}
         ${yalniz.automation ? sql`AND x.automation_rule_id IS NOT NULL` : sql``}
       ORDER BY x.opens_at DESC, x.id DESC
    `.execute(this.db);
    return rows;
  }

  /** Belirli bir anda yayında olan (açık gönderimi bulunan) küme anketleri. */
  async aktifAnda(b: Bakan, an: Date): Promise<number> {
    const { rows } = await sql<{ n: number }>`
      SELECT count(DISTINCT x.survey_id)::int AS n
        FROM dist.waves x JOIN survey.surveys s ON s.id = x.survey_id AND s.deleted_at IS NULL
       WHERE x.tenant_id = ${b.tenantId}::bigint AND NOT x.is_test AND x.state NOT IN ${BASLAMIS}
         AND x.opens_at <= ${an} AND x.closes_at >= ${an}
         AND (s.owner_id = ${b.userId}::bigint OR EXISTS (
               SELECT 1 FROM dist.invitations i WHERE i.wave_id = x.id AND ${kapsamSql(b.scope, 'i.unit_path_snap')}))
    `.execute(this.db);
    return rows[0]?.n ?? 0;
  }

  /** Kişinin silinmemiş anketi var mı (yoksa karşılama ekranı). */
  async anketiVar(b: Bakan): Promise<boolean> {
    const { rows } = await sql<{ x: number }>`
      SELECT 1 AS x FROM survey.surveys
       WHERE tenant_id = ${b.tenantId}::bigint AND owner_id = ${b.userId}::bigint AND deleted_at IS NULL LIMIT 1
    `.execute(this.db);
    return rows.length > 0;
  }

  /** Yaklaşan: planlı gönderimler ve 14 gün içinde kapanacak açık gönderimli anketler (kendi anketleri). */
  async yaklasan(
    b: Bakan,
    simdi: Date,
    sinir: Date,
  ): Promise<
    {
      kind: 'scheduled' | 'ending';
      surveyId: string;
      title: string;
      at: Date;
    }[]
  > {
    const { rows } = await sql<{
      kind: 'scheduled' | 'ending';
      surveyId: string;
      title: string;
      at: Date;
    }>`
      SELECT 'scheduled' AS kind, s.id::text AS "surveyId", s.title, min(x.opens_at) AS at
        FROM dist.waves x JOIN survey.surveys s ON s.id = x.survey_id AND s.deleted_at IS NULL
       WHERE x.tenant_id = ${b.tenantId}::bigint AND s.owner_id = ${b.userId}::bigint
         AND x.state = 'scheduled' AND NOT x.is_test AND x.opens_at > ${simdi}
       GROUP BY s.id, s.title
      UNION ALL
      SELECT 'ending', s.id::text, s.title, max(x.closes_at)
        FROM dist.waves x JOIN survey.surveys s ON s.id = x.survey_id AND s.deleted_at IS NULL
       WHERE x.tenant_id = ${b.tenantId}::bigint AND s.owner_id = ${b.userId}::bigint AND s.state = 'live'
         AND x.state = 'sending' AND NOT x.is_test
       GROUP BY s.id, s.title
      HAVING max(x.closes_at) > ${simdi} AND max(x.closes_at) <= ${sinir}
       ORDER BY at LIMIT 6
    `.execute(this.db);
    return rows;
  }

  /** Kişinin etkin otomatik gönderim kuralı sayısı. */
  async etkinKural(b: Bakan): Promise<number> {
    const { rows } = await sql<{ n: number }>`
      SELECT count(*)::int AS n FROM dist.automation_rules
       WHERE tenant_id = ${b.tenantId}::bigint AND owner_id = ${b.userId}::bigint AND status = 'active'
    `.execute(this.db);
    return rows[0]?.n ?? 0;
  }

  /** Kişinin kurallarında takip bekleyen müşteri ("yeni" durumdaki takip satırı, göç 044). */
  async takipBekleyen(b: Bakan): Promise<number> {
    const { rows } = await sql<{ n: number }>`
      SELECT count(*)::int AS n FROM dist.follow_ups f
        JOIN dist.automation_rules ar ON ar.id = f.rule_id
       WHERE ar.tenant_id = ${b.tenantId}::bigint AND ar.owner_id = ${b.userId}::bigint AND f.status = 'new'
    `.execute(this.db);
    return rows[0]?.n ?? 0;
  }

  /** Davet edilmiş, bağlantıyı henüz kullanmamış kullanıcılar (yöneticiler ekranındaki "bekleyen"). */
  async bekleyenKullanici(tenantId: string): Promise<number> {
    const { rows } = await sql<{ n: number }>`
      SELECT count(*)::int AS n FROM iam.users
       WHERE tenant_id = ${tenantId}::bigint AND password IS NULL AND status = 'active'
    `.execute(this.db);
    return rows[0]?.n ?? 0;
  }
}
