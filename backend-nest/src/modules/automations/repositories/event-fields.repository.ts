// Olay alanı kayıt defteri SQL'i (göç 061). Olaylarda değerler jsonb'de alan koduyla durur (yabancı anahtar yok).
import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import type { DB } from '../../../db/types.generated.js';

export interface AlanSatiri {
  id: string;
  code: string;
  label: string;
  name_key: string;
  kind: 'text' | 'number' | 'date' | 'choice';
  choices: string[];
  in_messages: boolean;
  created_at: Date;
}

const KOLONLAR = sql`id::text AS id, code, label, name_key, kind, choices, in_messages, created_at`;

@Injectable()
export class EventFieldsRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  transaction<T>(is: (trx: Kysely<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => is(trx));
  }

  async list(tenantId: string, trx?: Kysely<DB>): Promise<AlanSatiri[]> {
    const { rows } = await sql<AlanSatiri>`
      SELECT ${KOLONLAR} FROM dist.event_fields WHERE tenant_id = ${tenantId}::bigint ORDER BY id
    `.execute(trx ?? this.db);
    return rows;
  }

  async one(tenantId: string, id: string): Promise<AlanSatiri | null> {
    const { rows } = await sql<AlanSatiri>`
      SELECT ${KOLONLAR} FROM dist.event_fields
       WHERE tenant_id = ${tenantId}::bigint AND id = ${id}::bigint
    `.execute(this.db);
    return rows[0] ?? null;
  }

  async keyTaken(
    tenantId: string,
    key: string,
    exceptId: string | null,
  ): Promise<boolean> {
    const { rows } = await sql`
      SELECT 1 FROM dist.event_fields
       WHERE tenant_id = ${tenantId}::bigint AND name_key = ${key}
         AND (${exceptId}::bigint IS NULL OR id <> ${exceptId}::bigint) LIMIT 1
    `.execute(this.db);
    return rows.length > 0;
  }

  /** Alanı kullanan olay sayısı (bilgi amaçlı; silmeyi engellemez). */
  async usage(tenantId: string): Promise<Map<string, number>> {
    const { rows } = await sql<{ code: string; n: number }>`
      SELECT f.code, (SELECT count(*)::int FROM dist.automation_events e
                       WHERE e.tenant_id = f.tenant_id AND e.attributes ? f.code) AS n
        FROM dist.event_fields f WHERE f.tenant_id = ${tenantId}::bigint
    `.execute(this.db);
    return new Map(rows.map((r) => [r.code, r.n]));
  }

  /** Yeni alan; aynı anda aynı ad açıldıysa null (çakışma). */
  async insert(
    trx: Kysely<DB>,
    v: {
      tenantId: string;
      code: string;
      label: string;
      key: string;
      kind: string;
      choices: string[];
      inMessages: boolean;
      userId: string;
    },
  ): Promise<AlanSatiri | null> {
    const { rows } = await sql<AlanSatiri>`
      INSERT INTO dist.event_fields (tenant_id, code, label, name_key, kind, choices, in_messages, created_by)
      VALUES (${v.tenantId}::bigint, ${v.code}, ${v.label}, ${v.key}, ${v.kind},
              ${JSON.stringify(v.choices)}::jsonb, ${v.inMessages}, ${v.userId}::bigint)
      ON CONFLICT DO NOTHING
      RETURNING ${KOLONLAR}
    `.execute(trx);
    return rows[0] ?? null;
  }

  /** Ad, (seçimli alanda) seçenekler ve "mesajda kullan" değişir; kod ve tür sabit. */
  async update(
    trx: Kysely<DB>,
    tenantId: string,
    id: string,
    label: string,
    key: string,
    choices: string[],
    inMessages: boolean,
  ): Promise<void> {
    await sql`
      UPDATE dist.event_fields SET label = ${label}, name_key = ${key}, choices = ${JSON.stringify(choices)}::jsonb,
             in_messages = ${inMessages}
       WHERE tenant_id = ${tenantId}::bigint AND id = ${id}::bigint
    `.execute(trx);
  }

  async remove(trx: Kysely<DB>, tenantId: string, id: string): Promise<void> {
    await sql`
      DELETE FROM dist.event_fields WHERE tenant_id = ${tenantId}::bigint AND id = ${id}::bigint
    `.execute(trx);
  }
}
