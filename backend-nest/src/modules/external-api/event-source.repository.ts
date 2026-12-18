// Olay kaynağı SQL'i (göç 076): imza anahtarı (sys.integration_sources kind='events') ve
// dış olay ucuna gelen isteklerin günlüğü (dist.event_intake_log).
import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import { DATABASE } from '../../db/db.module.js';
import type { Database } from '../../db/kysely.js';
import type { DB } from '../../db/types.generated.js';

export type IstekDurumu =
  | 'ok'
  | 'partial'
  | 'rejected'
  | 'bad_signature'
  | 'needs_confirm'
  | 'skipped' // bütün satırlar atlandı (hata değil)
  | 'unauthorized'; // iptal edilmiş / süresi dolmuş anahtar

/** Hatalı istek sayılan durumlar (atlanan satır hata değildir). */
const HATALI = sql`('rejected', 'bad_signature', 'unauthorized')`;

/** İstek listesi süzgeci: hatalı istekler ya da satır atlanan istekler. */
export type IstekSuzgeci = 'failed' | 'skipped';

type SkipDetail = { row: number; reason: string };

export interface GunlukSatiri {
  id: string;
  at: string;
  keyName: string | null;
  eventType: string | null;
  rows: number;
  accepted: number;
  skipped: number;
  skipDetails: SkipDetail[] | null;
  status: IstekDurumu;
  error: string | null;
}

export interface Sayaclar {
  requests: number;
  accepted: number;
  skipped: number;
  failed: number;
  reasons: Record<string, number>;
}

@Injectable()
export class EventSourceRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  transaction<T>(is: (trx: Kysely<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => is(trx));
  }

  async signature(
    tenantId: string,
  ): Promise<{ enc: Buffer; last4: string } | null> {
    const { rows } = await sql<{ enc: Buffer; last4: string }>`
      SELECT secret_enc AS enc, secret_last4 AS last4 FROM sys.integration_sources
       WHERE tenant_id = ${tenantId}::bigint AND kind = 'events' AND secret_enc IS NOT NULL
    `.execute(this.db);
    return rows[0] ?? null;
  }

  /** İmza anahtarını yazar; null ise kaldırır (imza artık istenmez). */
  async setSignature(
    tenantId: string,
    actorId: string,
    v: { enc: Buffer; last4: string } | null,
  ): Promise<void> {
    await sql`
      INSERT INTO sys.integration_sources (tenant_id, kind, enabled, actor_id, secret_enc, secret_last4)
      VALUES (${tenantId}::bigint, 'events', true, ${actorId}::bigint, ${v?.enc ?? null}, ${v?.last4 ?? null})
      ON CONFLICT (tenant_id, kind) DO UPDATE SET
        actor_id = EXCLUDED.actor_id, secret_enc = EXCLUDED.secret_enc,
        secret_last4 = EXCLUDED.secret_last4, updated_at = now()
    `.execute(this.db);
  }

  async log(v: {
    tenantId: string;
    apiKeyId: string | null;
    eventType: string | null;
    rows: number;
    accepted: number;
    skipped: number;
    skipDetails?: SkipDetail[];
    status: IstekDurumu;
    error: string | null;
  }): Promise<void> {
    await sql`
      INSERT INTO dist.event_intake_log (tenant_id, api_key_id, event_type, row_ct, accepted_ct, skipped_ct, status, error, skip_details)
      VALUES (${v.tenantId}::bigint, ${v.apiKeyId}::bigint, ${v.eventType}, ${v.rows}, ${v.accepted},
              ${v.skipped}, ${v.status}, ${v.error}, ${JSON.stringify(v.skipDetails ?? [])}::jsonb)
    `.execute(this.db);
  }

  /** Son istekler; süzgeç ve dönem (saat) verilirse yalnız o türden, o dönemdekiler. */
  async recent(
    tenantId: string,
    limit: number,
    suzgec?: { tur: IstekSuzgeci; saat: number },
  ): Promise<GunlukSatiri[]> {
    const kosul = !suzgec
      ? sql``
      : sql`AND l.received_at > now() - make_interval(hours => ${suzgec.saat})
             AND ${suzgec.tur === 'failed' ? sql`l.status IN ${HATALI}` : sql`l.skipped_ct > 0`}`;
    const { rows } = await sql<GunlukSatiri>`
      SELECT l.id::text AS id, l.received_at::text AS at, k.name AS "keyName", l.event_type AS "eventType",
             l.row_ct AS rows, l.accepted_ct AS accepted, l.skipped_ct AS skipped, l.skip_details AS "skipDetails", l.status, l.error
        FROM dist.event_intake_log l
        LEFT JOIN sys.api_keys k ON k.id = l.api_key_id
       WHERE l.tenant_id = ${tenantId}::bigint ${kosul}
       ORDER BY l.id DESC LIMIT ${limit}
    `.execute(this.db);
    return rows;
  }

  /**
   * İptal edilmiş / süresi dolmuş anahtarla gelen olay isteğini yazar. Aynı anahtar için dakikada
   * en çok bir satır (sürekli deneyen sistem günlüğü şişirmesin). Kurum bağlamı çağırandadır.
   */
  async logUnauthorized(
    keyId: string,
    tenantId: string,
    error: string,
  ): Promise<void> {
    await sql`
      INSERT INTO dist.event_intake_log (tenant_id, api_key_id, status, error)
      SELECT ${tenantId}::bigint, ${keyId}::bigint, 'unauthorized', ${error}
       WHERE NOT EXISTS (SELECT 1 FROM dist.event_intake_log
                          WHERE api_key_id = ${keyId}::bigint AND status = 'unauthorized'
                            AND received_at > now() - interval '1 minute')
    `.execute(this.db);
  }

  /** Son `saat` saatin sayaçları. failed = reddedilen + imzası tutmayan + yetkisiz istek. */
  async stats(tenantId: string, saat: number): Promise<Sayaclar> {
    const { rows } = await sql<Sayaclar>`
      WITH period AS (
        SELECT accepted_ct, skipped_ct, status, skip_details
          FROM dist.event_intake_log
         WHERE tenant_id = ${tenantId}::bigint AND received_at > now() - make_interval(hours => ${saat})
      ), counts AS (
        SELECT item->>'reason' AS reason, count(*)::int AS n
          FROM period CROSS JOIN LATERAL jsonb_array_elements(skip_details) item
         WHERE skipped_ct > 0
         GROUP BY 1
      )
      SELECT coalesce((SELECT jsonb_object_agg(reason, n) FROM counts), '{}'::jsonb) AS reasons,
             count(*)::int AS requests,
             coalesce(sum(accepted_ct), 0)::int AS accepted,
             coalesce(sum(skipped_ct), 0)::int AS skipped,
             count(*) FILTER (WHERE status IN ${HATALI})::int AS failed
        FROM period
    `.execute(this.db);
    return rows[0];
  }

  async lastAccepted(tenantId: string): Promise<string | null> {
    const { rows } = await sql<{ at: string | null }>`
      SELECT max(received_at)::text AS at FROM dist.event_intake_log
       WHERE tenant_id = ${tenantId}::bigint AND accepted_ct > 0
    `.execute(this.db);
    return rows[0]?.at ?? null;
  }

  /** Olay gönderebilen (events:write) geçerli anahtarlar. */
  async eventKeys(
    tenantId: string,
  ): Promise<
    { id: string; name: string; prefix: string; lastUsedAt: string | null }[]
  > {
    const { rows } = await sql<{
      id: string;
      name: string;
      prefix: string;
      lastUsedAt: string | null;
    }>`
      SELECT id::text AS id, name, prefix, last_used_at::text AS "lastUsedAt"
        FROM sys.api_keys
       WHERE tenant_id = ${tenantId}::bigint AND 'events:write' = ANY(scopes)
         AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now())
       ORDER BY id DESC
    `.execute(this.db);
    return rows;
  }

  /** 90 günden eski günlük satırları silinir. */
  async purge(): Promise<number> {
    const r =
      await sql`DELETE FROM dist.event_intake_log WHERE received_at < now() - interval '90 days'`.execute(
        this.db,
      );
    return Number(r.numAffectedRows ?? 0);
  }
}
