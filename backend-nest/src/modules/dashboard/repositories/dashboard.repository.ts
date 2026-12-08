// Pano SQL'i (Faz 4 / 4.10, K13). Anket kümesi raporlarla aynı (K8): sahibi olduğu anketler ya da
// (rapor görme izniyle) kapsamında daveti bulunan anketler. İzin yoksa servis boş kapsam verir →
// yalnız kendi anketleri. Sayılar kapsamla daraltılmış davetlerden; test gönderimi sayılmaz.
import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type RawBuilder } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import type { DB } from '../../../db/types.generated.js';
import type { Scope } from '../../auth/lib/scope.js';
import { kapsamSql } from '../../auth/lib/scope-sql.js';
import { TEKRAR_SINIRI } from '../../automations/repositories/action-rules.repository.js';
import { raporErisimSql } from '../../reports/lib/report-access.js';
import type {
  CevapSiniri,
  PartiSiniri,
} from '../../reports/lib/report-sources.js';
import {
  cevapGorunurSql,
  gorunurSql,
} from '../../reports/repositories/report-summary.repository.js';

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

/** Anket bazında rapor erişimi (göç 075): özel erişimli ankette listede olmayan pano kümesine girmez. */
const erisim = (b: Bakan) =>
  raporErisimSql({ userId: b.userId, sistem: false }, sql`x.survey_id`);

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
         AND ${erisim(b)}
         ${yalniz.surveyId ? sql`AND x.survey_id = ${yalniz.surveyId}::bigint` : sql``}
         ${yalniz.automation ? sql`AND x.automation_rule_id IS NOT NULL` : sql``}
       ORDER BY x.opens_at DESC, x.id DESC
    `.execute(this.db);
    return rows;
  }

  /**
   * Gönderim karşılaştırması (24 Kasım, A4): [from, to] içinde elle yapılmış son `limit` gönderim, eskiden yeniye.
   * Sayılar dalgalar() ile aynı kapsamla; görünür cevap = raporda sayılan (release_no dolu).
   */
  async karsilastirma(
    b: Bakan,
    limit: number,
    from: Date,
    to: Date,
  ): Promise<
    (DalgaSayisi & { privacy: string; minGroup: number; visible: number })[]
  > {
    const ki = sql`(${sahip(b, sql`x.survey_id`)} OR ${kapsamSql(b.scope, 'i.unit_path_snap')})`;
    const kr = sql`(${sahip(b, sql`x.survey_id`)} OR ${kapsamSql(b.scope, 'r.unit_path')})`;
    const { rows } = await sql<
      DalgaSayisi & { privacy: string; minGroup: number; visible: number }
    >`
      SELECT * FROM (
        SELECT x.id::text AS id, x.survey_id::text AS "surveyId", s.title AS "surveyTitle", x.opens_at AS "opensAt",
               false AS automation, c.sent, c.completed, 0 AS delivered, 0 AS failed,
               x.privacy_mode::text AS privacy, x.min_group AS "minGroup",
               (SELECT count(*)::int FROM resp.responses r
                 WHERE r.wave_id = x.id AND NOT r.is_test AND r.release_no IS NOT NULL AND ${kr}) AS visible
          FROM dist.waves x
          JOIN survey.surveys s ON s.id = x.survey_id AND s.deleted_at IS NULL
          CROSS JOIN LATERAL (
            SELECT count(*)::int AS sent,
                   count(*) FILTER (WHERE i.progress_state = 'completed')::int AS completed
              FROM dist.invitations i WHERE i.wave_id = x.id AND ${ki}
          ) c
         WHERE x.tenant_id = ${b.tenantId}::bigint AND NOT x.is_test AND x.state NOT IN ${BASLAMIS}
           AND x.automation_rule_id IS NULL
           AND x.opens_at >= ${from} AND x.opens_at <= ${to}
           AND (${sahip(b, sql`x.survey_id`)} OR c.sent > 0)
           AND ${erisim(b)}
         ORDER BY x.opens_at DESC, x.id DESC
         LIMIT ${limit}
      ) son ORDER BY "opensAt", id
    `.execute(this.db);
    return rows;
  }

  /**
   * Gönderimlerin görünür sayısal cevapları ve sorunun puan bilgisi (ortalama puan için).
   * `sinir`: raporun o gönderim için verdiği parti sınırı (O5); `cevap`: soru başına cevap
   * sınırı (O15). Rapor ve pano aynı cevapları sayar.
   */
  async puanSatirlari(
    b: Bakan,
    dalgalar: string[],
    sinir: PartiSiniri,
    cevap: CevapSiniri | null = null,
  ): Promise<
    {
      waveId: string;
      value: number;
      type: string;
      reverse: boolean;
      points: number | null;
    }[]
  > {
    if (!dalgalar.length) return [];
    const kr = sql`(${sahip(b, sql`x.survey_id`)} OR ${kapsamSql(b.scope, 'r.unit_path')})`;
    const { rows } = await sql<{
      waveId: string;
      value: number;
      type: string;
      reverse: boolean;
      points: number | null;
    }>`
      SELECT r.wave_id::text AS "waveId", a.value_num::float AS value, q.type::text AS type, q.reverse,
             CASE WHEN jsonb_typeof(q.settings->'points') = 'number'
                  THEN (q.settings->>'points')::numeric::int END AS points
        FROM resp.answers a
        JOIN resp.responses r ON r.id = a.response_id
        JOIN dist.waves x ON x.id = r.wave_id
        JOIN survey.questions q ON q.id = a.question_id
       WHERE r.wave_id = ANY(${dalgalar}::bigint[]) AND NOT r.is_test AND ${gorunurSql(sinir)}
         AND ${cevapGorunurSql(cevap)}
         AND a.value_num IS NOT NULL AND a.option_id IS NULL AND ${kr} AND ${erisim(b)}
    `.execute(this.db);
    return rows;
  }

  /** "Aktif anketlerim": kişinin yayındaki anketleri; anket listesindeki "Aktif" sekmesiyle aynı tanım. */
  async aktifAnketlerim(b: Bakan): Promise<number> {
    const { rows } = await sql<{ n: number }>`
      SELECT count(*)::int AS n FROM survey.surveys
       WHERE tenant_id = ${b.tenantId}::bigint AND owner_id = ${b.userId}::bigint
         AND state = 'live' AND deleted_at IS NULL
    `.execute(this.db);
    return rows[0]?.n ?? 0;
  }

  /** Belirli bir anda yayında olan (açık gönderimi bulunan) KENDİ anketleri ("Aktif anketlerim" karşılaştırması). */
  async aktifAnda(b: Bakan, an: Date): Promise<number> {
    const { rows } = await sql<{ n: number }>`
      SELECT count(DISTINCT x.survey_id)::int AS n
        FROM dist.waves x JOIN survey.surveys s ON s.id = x.survey_id AND s.deleted_at IS NULL
       WHERE x.tenant_id = ${b.tenantId}::bigint AND NOT x.is_test AND x.state NOT IN ${BASLAMIS}
         AND x.opens_at <= ${an} AND x.closes_at >= ${an}
         AND s.owner_id = ${b.userId}::bigint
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
  /** Parolasını belirlemiş, etkin ama doğrulama uygulamasını (2FA) onaylamamış kullanıcı sayısı. */
  async ikiAsamasiz(tenantId: string): Promise<number> {
    const { rows } = await sql<{ n: number }>`
      SELECT count(*)::int AS n FROM iam.users u
       WHERE u.tenant_id = ${tenantId}::bigint AND u.status = 'active' AND u.password IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM iam.user_totp t WHERE t.user_id = u.id AND t.confirmed_at IS NOT NULL)
    `.execute(this.db);
    return rows[0]?.n ?? 0;
  }

  async bekleyenKullanici(tenantId: string): Promise<number> {
    const { rows } = await sql<{ n: number }>`
      SELECT count(*)::int AS n FROM iam.users
       WHERE tenant_id = ${tenantId}::bigint AND password IS NULL AND status = 'active'
    `.execute(this.db);
    return rows[0]?.n ?? 0;
  }

  // --- Başarısız otomatik işler (Sistem kartı). Tetikleyici: deneme hakkı bitmiş satırlar.
  // Portal: failed talepler; ACTION_CLOSED hata değildir (aksiyon portala gitmeden kapandı), kapanmış/iptal
  // aksiyonun talebi de yeniden denenmez. Sayım ve yeniden kuyruğa alma aynı koşulu kullanır.

  async basarisizIsler(
    tenantId: string,
  ): Promise<{ triggers: number; portal: number }> {
    const { rows } = await sql<{ triggers: number; portal: number }>`
      SELECT (SELECT count(*)::int FROM act.trigger_retries
               WHERE tenant_id = ${tenantId}::bigint AND attempts >= ${TEKRAR_SINIRI}) AS triggers,
             (SELECT count(*)::int FROM act.portal_tickets t
               WHERE t.tenant_id = ${tenantId}::bigint AND t.state = 'failed'
                 AND t.last_error IS DISTINCT FROM 'ACTION_CLOSED'
                 AND EXISTS (SELECT 1 FROM act.actions a WHERE a.id = t.action_id AND a.state NOT IN ('done', 'cancelled'))) AS portal
    `.execute(this.db);
    return rows[0] ?? { triggers: 0, portal: 0 };
  }

  /** Başarısız işleri sıfırlanmış sayaçla kuyruğa geri alır; kaç satır alındığını döner. */
  async basarisizlariKuyrugaAl(
    trx: Kysely<DB>,
    tenantId: string,
  ): Promise<{ triggers: number; portal: number }> {
    const t = await sql`
      UPDATE act.trigger_retries SET attempts = 0, next_try_at = now()
       WHERE tenant_id = ${tenantId}::bigint AND attempts >= ${TEKRAR_SINIRI}
    `.execute(trx);
    const p = await sql`
      UPDATE act.portal_tickets t SET state = 'pending', attempts = 0, next_try_at = now()
       WHERE t.tenant_id = ${tenantId}::bigint AND t.state = 'failed'
         AND t.last_error IS DISTINCT FROM 'ACTION_CLOSED'
         AND EXISTS (SELECT 1 FROM act.actions a WHERE a.id = t.action_id AND a.state NOT IN ('done', 'cancelled'))
    `.execute(trx);
    return {
      triggers: Number(t.numAffectedRows ?? 0),
      portal: Number(p.numAffectedRows ?? 0),
    };
  }

  transaction<T>(is: (trx: Kysely<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => is(trx));
  }
}
