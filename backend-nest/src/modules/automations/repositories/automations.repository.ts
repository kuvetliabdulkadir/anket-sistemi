// Otomatik gönderim kurallarının SQL'i (Faz 3 / 3.11b). Erişim: yalnız kuralın SAHİBİ (sahte API ile aynı).
// Olay sonucu ayrıca saklanmaz; tek kişilik gönderimin ve davetin durumundan okunur:
//   atlandı (skip_reason) · planlandı (gönderim henüz başlamadı) · dolduruldu · gönderildi
import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type RawBuilder } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import type { DB } from '../../../db/types.generated.js';
import { kapsamSql } from '../../auth/lib/scope-sql.js';
import type { Scope } from '../../auth/lib/scope.js';
import { kuralNormalle, type RuleConfig } from '../lib/rule-rules.js';

export interface KuralSatiri {
  id: string;
  name: string;
  survey_id: string | null;
  survey_title: string | null;
  status: 'draft' | 'active' | 'paused';
  event_type: string;
  config: RuleConfig;
  scope_names: string[];
  events7: number;
  sent7: number;
  skipped7: number;
  completed7: number;
  /** Anketin yayındaki son sürümü anonim mi (gizlilik yazılmamışsa anonim). */
  anonim: boolean;
  pause_reason: 'manual' | 'permission' | 'anonymous' | null;
  paused_at: Date | null;
  paused_by_name: string | null;
}

/**
 * Bir çalıştırmanın sonucu (planned / sent / completed / skipped).
 * Anonim gönderimde "yanıtladı" hiç söylenmez: tek kişilik gönderimde kimin cevapladığını verirdi.
 */
export const SONUC: RawBuilder<string> = sql<string>`
  CASE WHEN r.skip_reason IS NOT NULL THEN 'skipped'
       WHEN w.state IN ('draft', 'scheduled') THEN 'planned'
       WHEN i.progress_state = 'completed' AND w.privacy_mode = 'named' THEN 'completed'
       ELSE 'sent' END`;

/** Çalıştırma + gönderim + davet birleşimi (r, w, i takma adlarıyla). */
export const CALISTIRMA_FROM = sql`
  FROM dist.automation_runs r
  LEFT JOIN dist.waves w ON w.id = r.wave_id
  LEFT JOIN dist.invitations i ON i.wave_id = r.wave_id`;

/** Kuralın (k) anketi anonim mi: yayındaki son sürümden; yazılmamışsa anonim, yayında sürüm yoksa değil. */
export const ANONIM_SQL = sql<boolean>`
  COALESCE((SELECT COALESCE(v.definition->'settings'->>'privacy', 'anonymous') FROM survey.versions v
             WHERE v.survey_id = k.survey_id AND v.state = 'published'
             ORDER BY v.no DESC LIMIT 1), 'named') <> 'named'`;

const KURAL_SELECT = sql`
  SELECT k.id::text AS id, k.name, k.survey_id::text AS survey_id, s.title AS survey_title, k.status,
         k.event_type, k.config,
         coalesce((SELECT array_agg(u.name ORDER BY u.name) FROM org.units u
                    WHERE u.tenant_id = k.tenant_id
                      AND u.id::text = ANY(SELECT jsonb_array_elements_text(k.config->'units'))), '{}') AS scope_names,
         coalesce(o.events7, 0)::int AS events7, coalesce(o.sent7, 0)::int AS sent7,
         coalesce(o.skipped7, 0)::int AS skipped7, coalesce(o.completed7, 0)::int AS completed7,
         ${ANONIM_SQL} AS anonim,
         k.pause_reason, k.paused_at, pu.name AS paused_by_name
    FROM dist.automation_rules k
    LEFT JOIN iam.users pu ON pu.id = k.paused_by AND pu.tenant_id = k.tenant_id
    LEFT JOIN survey.surveys s ON s.id = k.survey_id AND s.tenant_id = k.tenant_id  -- yabancı anket adı okunmaz
    LEFT JOIN LATERAL (
      SELECT count(*) AS events7,
             count(*) FILTER (WHERE x.sonuc IN ('sent', 'completed')) AS sent7,
             count(*) FILTER (WHERE x.sonuc = 'skipped') AS skipped7,
             count(*) FILTER (WHERE x.sonuc = 'completed') AS completed7
        FROM (SELECT ${SONUC} AS sonuc ${CALISTIRMA_FROM}
               WHERE r.rule_id = k.id AND r.created_at >= now() - interval '7 days') x) o ON true`;

@Injectable()
export class AutomationsRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  transaction<T>(is: (trx: Kysely<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => is(trx));
  }

  async list(tenantId: string, ownerId: string): Promise<KuralSatiri[]> {
    const { rows } = await sql<KuralSatiri>`
      ${KURAL_SELECT}
       WHERE k.tenant_id = ${tenantId}::bigint AND k.owner_id = ${ownerId}::bigint
       ORDER BY (k.status = 'active') DESC, k.updated_at DESC
    `.execute(this.db);
    return rows;
  }

  async one(
    tenantId: string,
    ownerId: string,
    id: string,
  ): Promise<KuralSatiri | null> {
    if (!/^\d{1,18}$/.test(id)) return null;
    const { rows } = await sql<KuralSatiri>`
      ${KURAL_SELECT}
       WHERE k.id = ${id}::bigint AND k.tenant_id = ${tenantId}::bigint AND k.owner_id = ${ownerId}::bigint
    `.execute(this.db);
    // Eski kayıtta kanal alanları yok: güncel biçime getirilir
    const k = rows[0];
    return k ? { ...k, config: kuralNormalle(k.config) } : null;
  }

  /** Çakışma denetimi için sahibin diğer kuralları. */
  async siblings(
    tenantId: string,
    ownerId: string,
  ): Promise<
    { id: string; status: string; eventType: string; units: string[] }[]
  > {
    const { rows } = await sql<{
      id: string;
      status: string;
      event_type: string;
      units: string[];
    }>`
      SELECT id::text AS id, status, event_type,
             coalesce(ARRAY(SELECT jsonb_array_elements_text(config->'units')), '{}') AS units
        FROM dist.automation_rules WHERE tenant_id = ${tenantId}::bigint AND owner_id = ${ownerId}::bigint
    `.execute(this.db);
    return rows.map((r) => ({
      id: r.id,
      status: r.status,
      eventType: r.event_type,
      units: r.units,
    }));
  }

  /** Anketin yayındaki son sürümü anonim mi (gizlilik yazılmamışsa anonim). Yayında sürüm yoksa false. */
  async surveyAnonymous(tenantId: string, surveyId: string): Promise<boolean> {
    if (!/^\d{1,18}$/.test(surveyId)) return false;
    const { rows } = await sql<{ anonim: boolean }>`
      SELECT COALESCE(v.definition->'settings'->>'privacy', 'anonymous') <> 'named' AS anonim
        FROM survey.versions v JOIN survey.surveys s ON s.id = v.survey_id
       WHERE v.survey_id = ${surveyId}::bigint AND s.tenant_id = ${tenantId}::bigint AND v.state = 'published'
       ORDER BY v.no DESC LIMIT 1
    `.execute(this.db);
    return rows[0]?.anonim ?? false;
  }

  /** Kişinin gönderebileceği (yayında ya da planlı, sürümü yayınlanmış) KENDİ anketi mi? */
  async surveyPublished(
    tenantId: string,
    ownerId: string,
    surveyId: string,
  ): Promise<boolean> {
    if (!/^\d{1,18}$/.test(surveyId)) return false;
    const { rows } = await sql`
      SELECT 1 FROM survey.surveys s
       WHERE s.id = ${surveyId}::bigint AND s.tenant_id = ${tenantId}::bigint AND s.owner_id = ${ownerId}::bigint
         AND s.deleted_at IS NULL AND s.state IN ('scheduled', 'live')
         AND EXISTS (SELECT 1 FROM survey.versions v WHERE v.survey_id = s.id AND v.state = 'published')
    `.execute(this.db);
    return rows.length > 0;
  }

  /** Kurum izolasyonu: anket bu kurumda ve silinmemiş mi (taslakta da aranır; sahiplik etkinleştirmede). */
  async surveyInTenant(tenantId: string, surveyId: unknown): Promise<boolean> {
    if (typeof surveyId !== 'string' || !/^\d{1,18}$/.test(surveyId)) return false;
    const { rows } = await sql`
      SELECT 1 FROM survey.surveys
       WHERE id = ${surveyId}::bigint AND tenant_id = ${tenantId}::bigint
         AND deleted_at IS NULL
    `.execute(this.db);
    return rows.length > 0;
  }

  /**
   * Birimlerin HEPSİ bu kurumdaysa yolları (kapsam denetimi için); tek yabancı ya da olmayan
   * birim → null.
   */
  async unitPathsInTenant(tenantId: string, unitIds: readonly string[]): Promise<string[] | null> {
    const tekil = [...new Set(unitIds)];
    if (tekil.length === 0) return [];
    if (tekil.some((x) => !/^\d{1,18}$/.test(x))) return null;
    const { rows } = await sql<{ p: string }>`
      SELECT path::text AS p FROM org.units
       WHERE tenant_id = ${tenantId}::bigint AND id = ANY(${tekil}::bigint[])
    `.execute(this.db);
    return rows.length === tekil.length ? rows.map((r) => r.p) : null;
  }

  async insert(v: {
    tenantId: string;
    ownerId: string;
    config: RuleConfig;
    status: string;
  }): Promise<string> {
    const { rows } = await sql<{ id: string }>`
      INSERT INTO dist.automation_rules (tenant_id, owner_id, survey_id, name, status, event_type, config)
      VALUES (${v.tenantId}::bigint, ${v.ownerId}::bigint, ${v.config.surveyId}::bigint, ${v.config.name.trim()},
              ${v.status}, ${v.config.eventType}, ${JSON.stringify(v.config)}::jsonb)
      RETURNING id::text AS id
    `.execute(this.db);
    return rows[0]!.id;
  }

  /** Kuralı yazar; `durum` verilirse durum da değişir (etkinleştirme). */
  async update(
    id: string,
    config: RuleConfig,
    durum: string | null,
  ): Promise<void> {
    await sql`
      UPDATE dist.automation_rules
         SET survey_id = ${config.surveyId}::bigint, name = ${config.name.trim()}, event_type = ${config.eventType},
             config = ${JSON.stringify(config)}::jsonb, status = coalesce(${durum}, status), updated_at = now(),
             -- Etkinleştirilen kuralın duraklatma bilgisi silinir
             pause_reason = CASE WHEN ${durum}::text = 'active' THEN NULL ELSE pause_reason END,
             paused_by = CASE WHEN ${durum}::text = 'active' THEN NULL ELSE paused_by END,
             paused_at = CASE WHEN ${durum}::text = 'active' THEN NULL ELSE paused_at END
       WHERE id = ${id}::bigint
    `.execute(this.db);
  }

  /**
   * Durum geçişi: yalnız beklenen durumdaysa; değiştiyse true. Duraklatmada kim/ne zaman yazılır
   * (sebep: manual), sürdürmede silinir.
   */
  async setStatus(
    tenantId: string,
    ownerId: string,
    id: string,
    from: string,
    to: string,
  ): Promise<boolean> {
    const durdu = to === 'paused';
    const r = await sql`
      UPDATE dist.automation_rules
         SET status = ${to}, updated_at = now(),
             pause_reason = ${durdu ? 'manual' : null}, paused_by = ${durdu ? ownerId : null}::bigint,
             paused_at = ${durdu ? sql`now()` : null}
       WHERE id = ${id}::bigint AND tenant_id = ${tenantId}::bigint AND owner_id = ${ownerId}::bigint AND status = ${from}
    `.execute(this.db);
    return Number(r.numAffectedRows ?? 0) === 1;
  }

  /**
   * Son 30 günde bu kurala uyacak olay sayısı (birim ve işlem türü süzgeciyle; tahmin).
   * Olayın bayisi kişinin kapsamında olmalı (merkezi kapsamSql); boş birim süzgeci kapsamı genişletmez.
   */
  async estimate(tenantId: string, c: RuleConfig, scope: Scope): Promise<number> {
    const birimler = c.units.filter((u) => /^\d{1,18}$/.test(u));
    const { rows } = await sql<{ n: number }>`
      SELECT count(*)::int AS n FROM dist.automation_events e
        LEFT JOIN org.units cu ON cu.id = e.dealer_unit_id
       WHERE e.tenant_id = ${tenantId}::bigint AND e.event_type = ${c.eventType}
         AND e.occurred_at >= now() - interval '30 days' AND e.source <> 'test'
         AND (${c.category}::text IS NULL OR e.category = ${c.category})
         AND (cardinality(${birimler}::bigint[]) = 0 OR EXISTS (
               SELECT 1 FROM org.units ku WHERE ku.tenant_id = ${tenantId}::bigint
                 AND ku.id = ANY(${birimler}::bigint[]) AND cu.path <@ ku.path))
         AND ${kapsamSql(scope, 'cu.path')}
    `.execute(this.db);
    return rows[0]?.n ?? 0;
  }
}
