// Kişi kaynağı (şirket sisteminden çekme) SQL'i. Bağlantı ayarı sys.integration_sources (göç 076),
// çalışmaların kendisi people.import_batches'te (source = 'pull') durur: Excel geçmişiyle aynı tablo.
import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import { normRef } from '../../common/text/text.js';
import { DATABASE } from '../../db/db.module.js';
import type { Database } from '../../db/kysely.js';
import type { DB } from '../../db/types.generated.js';

export interface KaynakSatiri {
  enabled: boolean;
  base_url: string | null;
  secret_enc: Buffer | null;
  secret_last4: string | null;
  settings: Record<string, unknown>;
  actor_id: string | null;
  last_run_at: Date | null;
  last_status: 'ok' | 'blocked' | 'failed' | null;
  last_error: string | null;
  last_batch_id: string | null;
}

export interface CalismaSatiri {
  id: string;
  at: string;
  entity: 'people' | 'units';
  state: string;
  added: number;
  updated: number;
  skipped: number;
  deactivated: number;
  errors: number;
}

@Injectable()
export class PeopleSourceRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  transaction<T>(is: (trx: Kysely<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => is(trx));
  }

  async get(
    tenantId: string,
    kind: 'people' | 'events',
  ): Promise<KaynakSatiri | null> {
    const { rows } = await sql<KaynakSatiri>`
      SELECT enabled, base_url, secret_enc, secret_last4, settings, actor_id::text AS actor_id,
             last_run_at, last_status, last_error, last_batch_id::text AS last_batch_id
        FROM sys.integration_sources
       WHERE tenant_id = ${tenantId}::bigint AND kind = ${kind}
    `.execute(this.db);
    return rows[0] ?? null;
  }

  /** Ayarı yazar. secret undefined: gizli değere dokunulmaz; null: silinir. */
  async save(
    tenantId: string,
    kind: 'people' | 'events',
    v: {
      enabled: boolean;
      baseUrl: string | null;
      settings: Record<string, unknown>;
      actorId: string;
      secret?: { enc: Buffer; last4: string } | null;
    },
  ): Promise<void> {
    const gizliDegisti = v.secret !== undefined;
    const enc = v.secret ? v.secret.enc : null;
    const last4 = v.secret ? v.secret.last4 : null;
    await sql`
      INSERT INTO sys.integration_sources (tenant_id, kind, enabled, base_url, settings, actor_id, secret_enc, secret_last4)
      VALUES (${tenantId}::bigint, ${kind}, ${v.enabled}, ${v.baseUrl}, ${JSON.stringify(v.settings)}::jsonb,
              ${v.actorId}::bigint, ${enc}, ${last4})
      ON CONFLICT (tenant_id, kind) DO UPDATE SET
        enabled = EXCLUDED.enabled,
        base_url = EXCLUDED.base_url,
        settings = EXCLUDED.settings,
        actor_id = EXCLUDED.actor_id,
        secret_enc = CASE WHEN ${gizliDegisti} THEN EXCLUDED.secret_enc ELSE sys.integration_sources.secret_enc END,
        secret_last4 = CASE WHEN ${gizliDegisti} THEN EXCLUDED.secret_last4 ELSE sys.integration_sources.secret_last4 END,
        updated_at = now()
    `.execute(this.db);
  }

  /**
   * Zamanı gelen kişi kaynaklarını ALIR: last_run_at koşullu güncellenir, aynı kaynağı iki
   * tur (ya da iki süreç) birden alamaz. intervalMinutes 0 ise yalnız elle çalışır.
   */
  async claimDue(
    kiraci: string | null,
  ): Promise<{ tenantId: string; actorId: string }[]> {
    const { rows } = await sql<{ tenantId: string; actorId: string }>`
      UPDATE sys.integration_sources s SET last_run_at = now()
       WHERE s.kind = 'people' AND s.enabled AND s.actor_id IS NOT NULL
         AND s.base_url IS NOT NULL AND s.secret_enc IS NOT NULL
         AND COALESCE((s.settings->>'intervalMinutes')::int, 0) > 0
         AND (s.last_run_at IS NULL
              OR s.last_run_at + make_interval(mins => (s.settings->>'intervalMinutes')::int) <= now())
         ${kiraci ? sql`AND s.tenant_id = ${kiraci}::bigint` : sql``}
      RETURNING s.tenant_id::text AS "tenantId", s.actor_id::text AS "actorId"
    `.execute(this.db);
    return rows;
  }

  async finishRun(
    tenantId: string,
    v: {
      status: 'ok' | 'blocked' | 'failed';
      error: string | null;
      batchId: string | null;
    },
  ): Promise<void> {
    await sql`
      UPDATE sys.integration_sources
         SET last_run_at = now(), last_status = ${v.status}, last_error = ${v.error},
             last_batch_id = COALESCE(${v.batchId}::bigint, last_batch_id)
       WHERE tenant_id = ${tenantId}::bigint AND kind = 'people'
    `.execute(this.db);
  }

  /** Kurumun kodlu birimleri: normRef(kod) → kimlik (yalnız aktifler). */
  async unitCodes(tenantId: string): Promise<Map<string, string>> {
    const { rows } = await sql<{ id: string; code: string }>`
      SELECT id::text AS id, code FROM org.units
       WHERE tenant_id = ${tenantId}::bigint AND code IS NOT NULL AND status = 'active'
    `.execute(this.db);
    return new Map(rows.map((r) => [normRef(r.code), r.id]));
  }

  async rootUnit(tenantId: string): Promise<string | null> {
    const { rows } = await sql<{ id: string }>`
      SELECT id::text AS id FROM org.units WHERE tenant_id = ${tenantId}::bigint AND depth = 0 ORDER BY id LIMIT 1
    `.execute(this.db);
    return rows[0]?.id ?? null;
  }

  /** Şirket sisteminden gelmiş aktif kişi sayısı (%20 emniyet eşiğinin paydası). */
  async activeIntegrationCount(tenantId: string): Promise<number> {
    const { rows } = await sql<{ n: number }>`
      SELECT count(*)::int AS n FROM people.persons
       WHERE tenant_id = ${tenantId}::bigint AND status = 'active' AND source = 'integration'
    `.execute(this.db);
    return rows[0]?.n ?? 0;
  }

  /** Son çekme çalışmaları (kişi ve birim partileri), en yeni önce. */
  async runs(tenantId: string, limit: number): Promise<CalismaSatiri[]> {
    const { rows } = await sql<CalismaSatiri>`
      SELECT id::text AS id, created_at::text AS at, entity, state,
             added_ct AS added, updated_ct AS updated, skipped_ct AS skipped,
             deactivated_ct AS deactivated, error_ct AS errors
        FROM people.import_batches
       WHERE tenant_id = ${tenantId}::bigint AND source = 'pull'
       ORDER BY id DESC LIMIT ${limit}
    `.execute(this.db);
    return rows;
  }

  /** Bir çalışmanın hatalı/atlanan satırları (en çok n). Ham satırın kendisi değil, ad ve sebep. */
  async runIssues(
    tenantId: string,
    batchId: string,
    n: number,
  ): Promise<
    { rowNo: number; name: string; outcome: string | null; errors: unknown }[]
  > {
    const { rows } = await sql<{
      rowNo: number;
      name: string;
      outcome: string | null;
      errors: unknown;
    }>`
      SELECT r.row_no AS "rowNo",
             trim(coalesce(r.raw->>'firstName', r.raw->>'name', '') || ' ' || coalesce(r.raw->>'lastName', '')) AS name,
             r.outcome, r.errors
        FROM people.import_rows r
        JOIN people.import_batches b ON b.id = r.batch_id
       WHERE b.tenant_id = ${tenantId}::bigint AND b.id = ${batchId}::bigint AND b.source = 'pull'
         -- 'skip' değişmeyen satır da demek: yalnız sebebi (errors) yazılmış olanlar gelir
         AND (r.errors IS NOT NULL OR r.outcome IN ('error', 'deactivate'))
       ORDER BY r.row_no LIMIT ${n}
    `.execute(this.db);
    return rows;
  }
}
