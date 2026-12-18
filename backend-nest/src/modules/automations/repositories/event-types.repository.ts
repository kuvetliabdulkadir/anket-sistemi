// Kuruma özel olay türleri SQL'i (göç 059). Kural ve olaylar türü düz metin kodla saklar (yabancı anahtar
// yok), bu yüzden kullanım sayımı event_type kolonlarından yapılır.
import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import type { DB } from '../../../db/types.generated.js';

export interface TurSatiri {
  id: string;
  code: string;
  label: string;
  name_key: string;
  created_at: Date;
}

@Injectable()
export class EventTypesRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  transaction<T>(is: (trx: Kysely<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => is(trx));
  }

  async list(tenantId: string, trx?: Kysely<DB>): Promise<TurSatiri[]> {
    const { rows } = await sql<TurSatiri>`
      SELECT id::text AS id, code, label, name_key, created_at FROM dist.event_types
       WHERE tenant_id = ${tenantId}::bigint ORDER BY id
    `.execute(trx ?? this.db);
    return rows;
  }

  /** Listedeki her tür için kural ve olay sayısı (kod → sayılar). */
  async usage(
    tenantId: string,
  ): Promise<Map<string, { rules: number; events: number }>> {
    const { rows } = await sql<{ code: string; rules: number; events: number }>`
      SELECT t.code,
             (SELECT count(*)::int FROM dist.automation_rules r
               WHERE r.tenant_id = t.tenant_id AND r.event_type = t.code) AS rules,
             (SELECT count(*)::int FROM dist.automation_events e
               WHERE e.tenant_id = t.tenant_id AND e.event_type = t.code) AS events
        FROM dist.event_types t WHERE t.tenant_id = ${tenantId}::bigint
    `.execute(this.db);
    return new Map(rows.map((r) => [r.code, r]));
  }

  async setArchive(tenant: string, owner: string, code: string, archived: boolean) {
    const { rows } = await sql`
      UPDATE iam.users u SET event_archive = jsonb_set(u.event_archive, ARRAY[${code}::text],
        jsonb_build_object('archived', ${archived}::boolean, 'at', now()))
      WHERE u.tenant_id=${tenant}::bigint AND u.id=${owner}::bigint
        AND EXISTS (SELECT 1 FROM dist.automation_events e
          WHERE e.tenant_id=u.tenant_id AND e.event_type=${code})
      RETURNING u.id
    `.execute(this.db);
    return rows.length > 0;
  }

  async overview(tenant: string, owner: string) {
    const { rows } = await sql<{
      code: string; count: number; archived: boolean; lastAt: string; fields: string[];
      rules: {
        id: string; own: boolean; name: string; title: string | null; status: string;
        pauseReason: string | null; pausedAt: string | null; pausedBy: string | null;
      }[];
    }>`
      WITH activity AS (
        SELECT event_type, count(*)::int AS count, max(created_at) AS last_at
        FROM dist.automation_events WHERE tenant_id = ${tenant}::bigint GROUP BY event_type
      )
      SELECT a.event_type AS code, a.count, a.last_at AS "lastAt",
        CASE WHEN (u.event_archive->a.event_type->>'at')::timestamptz >= a.last_at
          THEN (u.event_archive->a.event_type->>'archived')::boolean
          ELSE a.last_at < now() - interval '30 days' END AS archived,
        ARRAY(SELECT DISTINCT f.label FROM dist.automation_events e
          CROSS JOIN LATERAL jsonb_object_keys(e.attributes) k(code)
          JOIN dist.event_fields f ON f.tenant_id=e.tenant_id AND f.code=k.code
          WHERE e.tenant_id=${tenant}::bigint AND e.event_type=a.event_type ORDER BY f.label) AS fields,
        COALESCE((SELECT jsonb_agg(jsonb_build_object(
          'id', r.id::text, 'own', r.owner_id=${owner}::bigint, 'name', r.name, 'title', s.title, 'status', r.status,
          -- Duraklatma: sebep, zaman, kim (boşsa sistem)
          -- Duraklatanın adı yalnız kuralın sahibine
          'pauseReason', r.pause_reason, 'pausedAt', r.paused_at,
          'pausedBy', CASE WHEN r.owner_id=${owner}::bigint THEN pu.name END))
          FROM dist.automation_rules r LEFT JOIN survey.surveys s ON s.id=r.survey_id AND s.tenant_id=r.tenant_id
          LEFT JOIN iam.users pu ON pu.id=r.paused_by AND pu.tenant_id=r.tenant_id
          WHERE r.tenant_id=${tenant}::bigint AND r.event_type=a.event_type), '[]'::jsonb) AS rules
      FROM activity a JOIN iam.users u ON u.id=${owner}::bigint AND u.tenant_id=${tenant}::bigint ORDER BY a.last_at DESC
    `.execute(this.db);
    return rows;
  }

  async one(tenantId: string, id: string): Promise<TurSatiri | null> {
    const { rows } = await sql<TurSatiri>`
      SELECT id::text AS id, code, label, name_key, created_at FROM dist.event_types
       WHERE tenant_id = ${tenantId}::bigint AND id = ${id}::bigint
    `.execute(this.db);
    return rows[0] ?? null;
  }

  /** Aynı kurumda eşleştirme anahtarı çakışıyor mu (kendisi hariç). */
  async keyTaken(
    tenantId: string,
    key: string,
    exceptId: string | null,
  ): Promise<boolean> {
    const { rows } = await sql`
      SELECT 1 FROM dist.event_types
       WHERE tenant_id = ${tenantId}::bigint AND name_key = ${key}
         AND (${exceptId}::bigint IS NULL OR id <> ${exceptId}::bigint) LIMIT 1
    `.execute(this.db);
    return rows.length > 0;
  }

  /** Yeni tür; aynı anda başka istek aynı adı açtıysa null (çakışma). */
  async insert(
    trx: Kysely<DB>,
    v: {
      tenantId: string;
      code: string;
      label: string;
      key: string;
      userId: string;
    },
  ): Promise<TurSatiri | null> {
    const { rows } = await sql<TurSatiri>`
      INSERT INTO dist.event_types (tenant_id, code, label, name_key, created_by)
      VALUES (${v.tenantId}::bigint, ${v.code}, ${v.label}, ${v.key}, ${v.userId}::bigint)
      ON CONFLICT DO NOTHING
      RETURNING id::text AS id, code, label, name_key, created_at
    `.execute(trx);
    return rows[0] ?? null;
  }

  /** Yalnız ad ve eşleştirme anahtarı değişir; kod sabit. */
  async rename(
    trx: Kysely<DB>,
    tenantId: string,
    id: string,
    label: string,
    key: string,
  ): Promise<void> {
    await sql`
      UPDATE dist.event_types SET label = ${label}, name_key = ${key}
       WHERE tenant_id = ${tenantId}::bigint AND id = ${id}::bigint
    `.execute(trx);
  }

  async remove(trx: Kysely<DB>, tenantId: string, id: string): Promise<void> {
    await sql`
      DELETE FROM dist.event_types WHERE tenant_id = ${tenantId}::bigint AND id = ${id}::bigint
    `.execute(trx);
  }
}
