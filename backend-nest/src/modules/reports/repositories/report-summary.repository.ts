// Rapor özetinin SQL'i (Faz 4 / 4.3b). Erişim kuralı listeyle aynı (K8): sahip her şeyi,
// report.view izni olan yalnız kapsamındaki davet ve cevapları görür.
// `tumu`: sahip ya da süper yönetici → kapsam koşulu uygulanmaz.
// Raporda yalnız GÖRÜNÜR cevaplar (release_no dolu) sayılır; bekleyenler yalnız "tamamlanan" sayısında.
import { Inject, Injectable } from '@nestjs/common';
import { sql, type RawBuilder } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import { AuditService } from '../../../audit/audit.service.js';
import type { Scope } from '../../auth/lib/scope.js';
import { kapsamSql, type YolKolonu } from '../../auth/lib/scope-sql.js';
import { raporErisimSql, type RaporKimi } from '../lib/report-access.js';
import type {
  CevapSayisi,
  CevapSiniri,
  DalgaSatiri,
  PartiSayisi,
  PartiSiniri,
} from '../lib/report-sources.js';
import type { PuanSatiri, SoruBilgisi } from '../lib/report-summary.js';

export interface AnketBasligi {
  id: string;
  title: string;
  subtitle: string | null;
  state: string;
  privacy: string | null;
  sahip: boolean;
}

export interface KapsamKosulu {
  tumu: boolean;
  scope: Scope;
  /** Kaynak başına parti sınırı (güvenlik O5); yoksa her görünür cevap sayılır. */
  sinir?: PartiSiniri | null;
  /** Soru × gönderim başına cevap sınırı (güvenlik O15); yoksa her görünür cevap sayılır. */
  cevap?: CevapSiniri | null;
}

/**
 * Bir CEVABIN (resp.answers satırı; `q` soru, `r` cevap takma adı) sonuçlarda sayılıp
 * sayılmayacağı: sorusunun o gönderimdeki sınırı içinde mi (O15). Kart, "Diğer" metinleri,
 * özet KPI ve boyut puanı, kırılım değeri ve Genel Bakış puanı bu koşulu kullanır.
 */
export const cevapGorunurSql = (
  sinir?: CevapSiniri | null,
): RawBuilder<unknown> =>
  sinir
    ? sql`r.release_no <= COALESCE((SELECT t.p FROM unnest(${sinir.lineages}::uuid[], ${sinir.dalgalar}::bigint[],
                                                          ${sinir.partiler}::int[]) AS t(l, w, p)
                                     WHERE t.l = q.lineage_id AND t.w = r.wave_id), -1)`
    : sql`TRUE`;

/**
 * Raporda sayılan cevap: görünür (release_no dolu) ve sınır varsa gönderiminin sınırı içinde.
 * Bütün rapor sorguları bu koşulu kullanır; dışa aktarma da aynı uçlardan beslenir.
 */
export const gorunurSql = (sinir?: PartiSiniri | null): RawBuilder<unknown> =>
  sinir
    ? sql`r.release_no <= COALESCE((SELECT t.p FROM unnest(${sinir.dalgalar}::bigint[], ${sinir.partiler}::int[]) AS t(w, p)
                                     WHERE t.w = r.wave_id), 0)`
    : sql`r.release_no IS NOT NULL`;

const BASLAMIS = sql`('draft', 'scheduled')`;
/** Rapor açılışı aynı kişi + aynı rapor için bu süre içinde tekrar yazılmaz. */
const GORUNTULEME_ARALIGI = sql`interval '10 minutes'`;

const kosul = (k: KapsamKosulu, kolon: YolKolonu): RawBuilder<unknown> =>
  k.tumu ? sql`TRUE` : kapsamSql(k.scope, kolon);

@Injectable()
export class ReportSummaryRepository {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  /** Anket raporu bu kullanıcıya açık mı? Açıksa başlık bilgisi, değilse null (→ 404). */
  async access(
    tenantId: string,
    anketId: string,
    kim: RaporKimi,
    scope: Scope,
  ): Promise<AnketBasligi | null> {
    const userId = kim.userId;
    const { rows } = await sql<AnketBasligi>`
      SELECT s.id::text AS id, s.title, s.state::text AS state, (s.owner_id = ${userId}::bigint) AS sahip,
             d.definition->>'subtitle' AS subtitle,
             -- Anonimlik gönderimden okunur: bir başlamış gönderim anonimse rapor anonimdir,
             -- son sürüm sonradan "isimli" yapılsa da eski anonim cevapların kilidi kalkmaz.
             CASE WHEN EXISTS (SELECT 1 FROM dist.waves x
                                WHERE x.survey_id = s.id AND x.state NOT IN ${BASLAMIS}
                                  AND x.privacy_mode = 'anonymous')
                  THEN 'anonymous' ELSE d.definition->'settings'->>'privacy' END AS privacy
        FROM survey.surveys s
        LEFT JOIN LATERAL (
          SELECT v.definition FROM survey.versions v
           WHERE v.survey_id = s.id AND v.definition IS NOT NULL ORDER BY v.no DESC LIMIT 1
        ) d ON true
       WHERE s.tenant_id = ${tenantId}::bigint AND s.id = ${anketId}::bigint AND s.deleted_at IS NULL
         AND s.state IN ('live', 'closed', 'archived')
         AND ${raporErisimSql(kim, sql`s.id`)}
         AND (s.owner_id = ${userId}::bigint OR EXISTS (
               SELECT 1 FROM dist.invitations i JOIN dist.waves x ON x.id = i.wave_id
                WHERE x.survey_id = s.id AND x.state NOT IN ${BASLAMIS}
                  AND ${kapsamSql(scope, 'i.unit_path_snap')}))
    `.execute(this.db);
    return rows[0] ?? null;
  }

  /** Başlamış gönderimler, başlangıç sırasıyla; sayılar kapsamla daraltılmış. */
  async waves(anketId: string, k: KapsamKosulu): Promise<DalgaSatiri[]> {
    const ki = kosul(k, 'i.unit_path_snap');
    const kr = kosul(k, 'r.unit_path');
    const { rows } = await sql<DalgaSatiri>`
      SELECT x.id::text AS id, x.name, x.automation_rule_id::text AS rule_id, ar.name AS rule_name,
             x.opens_at, x.min_group::int AS min_group,
             (SELECT count(*) FROM dist.invitations i WHERE i.wave_id = x.id AND ${ki})::int AS invited,
             (SELECT count(DISTINCT i.id) FROM dist.invitations i
                JOIN dist.messages m ON m.invitation_id = i.id AND m.kind = 'invite'
               WHERE i.wave_id = x.id AND m.state IN ('sent', 'delivered', 'read') AND ${ki})::int AS sent,
             (SELECT count(DISTINCT i.id) FROM dist.invitations i
                JOIN dist.messages m ON m.invitation_id = i.id AND m.kind = 'invite'
               -- K14: e-postada teslim bildirimi yok; sunucunun kabul ettiği (sent) e-posta iletildi sayılır
               -- (pano "Son gönderimler" ile aynı sonuç). SMS/WhatsApp'ta yalnız teslim bildirimi sayılır.
               WHERE i.wave_id = x.id AND (m.state IN ('delivered', 'read') OR (m.channel = 'email' AND m.state = 'sent'))
                 AND ${ki})::int AS delivered,
             (SELECT count(*) FROM resp.responses r
               WHERE r.wave_id = x.id AND NOT r.is_test AND ${kr})::int AS n,
             (SELECT count(*) FROM resp.responses r
               WHERE r.wave_id = x.id AND NOT r.is_test AND r.release_no IS NOT NULL AND ${kr})::int AS gorunur
        FROM dist.waves x
        LEFT JOIN dist.automation_rules ar ON ar.id = x.automation_rule_id
       WHERE x.survey_id = ${anketId}::bigint AND x.state NOT IN ${BASLAMIS}
       ORDER BY x.opens_at NULLS LAST, x.id
    `.execute(this.db);
    return rows;
  }

  /** Kapsamdaki anonim cevapların gönderim ve parti başına sayısı (parti sınırı için). */
  async partiSayilari(
    anketId: string,
    k: KapsamKosulu,
  ): Promise<PartiSayisi[]> {
    const { rows } = await sql<PartiSayisi>`
      SELECT r.wave_id::text AS dalga, r.release_no AS no, count(*)::int AS n
        FROM resp.responses r JOIN dist.waves x ON x.id = r.wave_id
       WHERE x.survey_id = ${anketId}::bigint AND x.state NOT IN ${BASLAMIS}
         AND NOT r.is_test AND r.release_no > 0 AND ${kosul(k, 'r.unit_path')}
       GROUP BY 1, 2
    `.execute(this.db);
    return rows;
  }

  /**
   * Görünür cevapların gönderim × parti sayısı ve soru kökü başına soruya cevap veren sayısı
   * (cevap sınırı için, O15). Parti sınırı (k.sinir) uygulanmış küme.
   */
  async cevapSayilari(
    dalgalar: string[],
    k: KapsamKosulu,
  ): Promise<{ yanitlar: CevapSayisi[]; cevaplar: CevapSayisi[] }> {
    const kosulR = sql`r.wave_id = ANY(${dalgalar}::bigint[]) AND NOT r.is_test AND ${gorunurSql(k.sinir)}
                       AND ${kosul(k, 'r.unit_path')}`;
    const yanitlar = await sql<CevapSayisi>`
      SELECT r.wave_id::text AS dalga, r.release_no AS no, count(*)::int AS n
        FROM resp.responses r WHERE ${kosulR} GROUP BY 1, 2
    `.execute(this.db);
    const cevaplar = await sql<CevapSayisi>`
      SELECT r.wave_id::text AS dalga, r.release_no AS no, q.lineage_id::text AS lineage,
             count(DISTINCT r.id)::int AS n
        FROM resp.answers a JOIN resp.responses r ON r.id = a.response_id
        JOIN survey.questions q ON q.id = a.question_id
       WHERE ${kosulR} GROUP BY 1, 2, 3
    `.execute(this.db);
    return { yanitlar: yanitlar.rows, cevaplar: cevaplar.rows };
  }

  /** Seçili gönderimlerin sürümlerindeki sorular. */
  async questions(dalgalar: string[]): Promise<SoruBilgisi[]> {
    const { rows } = await sql<SoruBilgisi>`
      SELECT q.id::text AS id, q.lineage_id::text AS lineage, q.type::text AS type, q.reverse,
             CASE WHEN jsonb_typeof(q.settings->'points') = 'number'
                  THEN (q.settings->>'points')::numeric::int END AS points,
             q.dimension, sec.title AS section, (COALESCE(sec.sort, 0) * 1000 + q.sort)::int AS sort
        FROM survey.questions q
        LEFT JOIN survey.sections sec ON sec.id = q.section_id
       WHERE q.version_id IN (SELECT DISTINCT version_id FROM dist.waves WHERE id = ANY(${dalgalar}::bigint[]))
    `.execute(this.db);
    return rows;
  }

  /** Görünür cevaplardaki sayısal değerler (ölçek, NPS, matris satırı). Sıralama ve seçenek hariç. */
  async scores(dalgalar: string[], k: KapsamKosulu): Promise<PuanSatiri[]> {
    const { rows } = await sql<PuanSatiri>`
      SELECT a.question_id::text AS "questionId", a.value_num::float AS value
        FROM resp.answers a JOIN resp.responses r ON r.id = a.response_id
        JOIN survey.questions q ON q.id = a.question_id
       WHERE r.wave_id = ANY(${dalgalar}::bigint[]) AND NOT r.is_test AND ${gorunurSql(k.sinir)}
         AND a.value_num IS NOT NULL AND a.option_id IS NULL AND ${kosul(k, 'r.unit_path')}
         AND ${cevapGorunurSql(k.cevap)}
    `.execute(this.db);
    return rows;
  }

  /** Görünür cevapların günlere dağılımı, son günü / anı ve yorum olup olmadığı. */
  async days(
    dalgalar: string[],
    k: KapsamKosulu,
  ): Promise<{
    gunler: { gun: string; n: number }[];
    sonGun: string | null;
    sonAn: Date | null;
    yorumVar: boolean;
  }> {
    const kr = kosul(k, 'r.unit_path');
    const gunler = await sql<{ gun: string; n: number }>`
      SELECT r.submitted_on::text AS gun, count(*)::int AS n
        FROM resp.responses r
       WHERE r.wave_id = ANY(${dalgalar}::bigint[]) AND NOT r.is_test AND ${gorunurSql(k.sinir)} AND ${kr}
       GROUP BY 1 ORDER BY 1
    `.execute(this.db);
    const gorunurler = sql`
      SELECT r.id, r.submitted_at FROM resp.responses r
       WHERE r.wave_id = ANY(${dalgalar}::bigint[]) AND NOT r.is_test AND ${gorunurSql(k.sinir)} AND ${kr}`;
    const ek = await sql<{ son_an: Date | null; yorum: boolean }>`
      WITH g AS (${gorunurler})
      SELECT (SELECT max(submitted_at) FROM g) AS son_an,
             EXISTS (SELECT 1 FROM resp.comments c WHERE c.response_id IN (SELECT id FROM g)) AS yorum
    `.execute(this.db);
    const g = gunler.rows;
    return {
      gunler: g,
      sonGun: g.length ? g[g.length - 1]!.gun : null,
      sonAn: ek.rows[0]?.son_an ?? null,
      yorumVar: ek.rows[0]?.yorum ?? false,
    };
  }

  /** "Rapor görüntülendi" kaydı; aynı kişi aynı raporu kısa sürede tekrar açarsa yazılmaz. */
  recordView(
    tenantId: string,
    userId: string,
    anketId: string,
    ip: string | null,
  ): Promise<void> {
    return this.kaydet('report.viewed', tenantId, userId, anketId, ip);
  }

  /**
   * Özel erişimli ankette listede olmayan kişinin denemesi (göç 075). Yalnız anket gerçekten özel ve
   * kişi sahip/listede değilse yazılır (yanlış kimlik ya da kapsam dışı 404'ler kayda girmez).
   */
  async recordDenied(
    tenantId: string,
    userId: string,
    anketId: string,
  ): Promise<void> {
    const { rows } = await sql<{ x: number }>`
      SELECT 1 AS x FROM survey.surveys s
       WHERE s.tenant_id = ${tenantId}::bigint AND s.id = ${anketId}::bigint AND s.deleted_at IS NULL
         AND s.report_access = 'restricted' AND s.owner_id <> ${userId}::bigint
         AND NOT EXISTS (SELECT 1 FROM survey.report_viewers v
                          WHERE v.survey_id = s.id AND v.user_id = ${userId}::bigint)
    `.execute(this.db);
    if (rows.length)
      await this.kaydet('report.accessDenied', tenantId, userId, anketId, null);
  }

  /** Denetim satırı; aynı kişi + rapor + eylem kısa sürede tekrar yazılmaz. */
  private async kaydet(
    action: 'report.viewed' | 'report.accessDenied',
    tenantId: string,
    userId: string,
    anketId: string,
    ip: string | null,
  ): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      const yakin = await sql<{ x: number }>`
        SELECT 1 AS x FROM audit.log
         WHERE tenant_id = ${tenantId}::bigint AND actor_id = ${userId}::bigint
           AND action = ${action} AND subject_type = 'survey' AND subject_id = ${anketId}
           AND created_at > now() - ${GORUNTULEME_ARALIGI}
         LIMIT 1
      `.execute(trx);
      if (yakin.rows.length) return;
      await this.audit.append(trx, {
        tenantId,
        actorId: userId,
        action,
        subjectType: 'survey',
        subjectId: anketId,
        ip,
      });
    });
  }
}
