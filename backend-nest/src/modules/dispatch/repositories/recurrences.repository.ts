// Tekrarlayan gönderim SQL'i (dist.recurrences, göç 049). Faz 6 / 6.6.
//
// Çift dönem olmaz: dönem gönderimi (recurrence_id, period_no) tekil; ilerletme koşullu UPDATE
// (`runs_done` beklenen değerdeyse). İki zamanlayıcı aynı dönemi açmaya kalkarsa biri tekillikten
// düşer, öteki ilerletir.
import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import type { DB } from '../../../db/types.generated.js';
import type { Siklik } from '../lib/recurrence-rules.js';

export interface TekrarSatiri {
  id: string;
  tenant_id: string;
  survey_id: string;
  survey_title: string;
  survey_state: string;
  survey_deleted: boolean;
  created_by: string;
  creator_name: string;
  creator_active: boolean;
  creator_super: boolean;
  name: string;
  status: 'active' | 'paused' | 'ended';
  cadence: Siklik;
  every_weeks: number | null;
  start_on: string;
  send_time: string;
  open_days: number;
  ends_on: string | null;
  max_runs: number | null;
  runs_done: number;
  next_run_at: Date | null;
  template: Record<string, unknown>;
  pause_reason: 'manual' | 'permission' | 'survey' | null;
  last_error: string | null;
  last_run_at: Date | null;
  created_at: Date;
  wave_count: number;
}

const SECIM = sql`
  SELECT r.id::text AS id, r.tenant_id::text AS tenant_id, r.survey_id::text AS survey_id,
         s.title AS survey_title, s.state::text AS survey_state, (s.deleted_at IS NOT NULL) AS survey_deleted,
         r.created_by::text AS created_by, u.name AS creator_name,
         (u.status = 'active' AND u.purged_at IS NULL) AS creator_active, u.is_super_admin AS creator_super,
         r.name, r.status, r.cadence, r.every_weeks, r.start_on::text AS start_on, r.send_time, r.open_days,
         r.ends_on::text AS ends_on, r.max_runs, r.runs_done, r.next_run_at, r.template, r.pause_reason,
         r.last_error, r.last_run_at, r.created_at,
         (SELECT count(*)::int FROM dist.waves w WHERE w.recurrence_id = r.id) AS wave_count
    FROM dist.recurrences r
    JOIN survey.surveys s ON s.id = r.survey_id
    JOIN iam.users u ON u.id = r.created_by`;

@Injectable()
export class RecurrencesRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async insert(
    trx: Kysely<DB>,
    v: {
      tenantId: string;
      surveyId: string;
      userId: string;
      name: string;
      cadence: Siklik;
      everyWeeks: number | null;
      startOn: string;
      sendTime: string;
      openDays: number;
      endsOn: string | null;
      maxRuns: number | null;
      template: Record<string, unknown>;
      runsDone: number;
      nextRunAt: Date | null;
    },
  ): Promise<string> {
    const { rows } = await sql<{ id: string }>`
      INSERT INTO dist.recurrences (tenant_id, survey_id, created_by, name, status, cadence, every_weeks,
                                    start_on, send_time, open_days, ends_on, max_runs, runs_done,
                                    next_run_at, template, last_run_at)
      VALUES (${v.tenantId}::bigint, ${v.surveyId}::bigint, ${v.userId}::bigint, ${v.name},
              ${v.nextRunAt ? 'active' : 'ended'}, ${v.cadence}, ${v.everyWeeks}, ${v.startOn}::date,
              ${v.sendTime}, ${v.openDays}, ${v.endsOn}::date, ${v.maxRuns}, ${v.runsDone},
              ${v.nextRunAt}, ${JSON.stringify(v.template)}::jsonb,
              ${v.runsDone > 0 ? new Date() : null})
      RETURNING id::text AS id
    `.execute(trx);
    return rows[0]!.id;
  }

  /** Vadesi gelen etkin tanımlar (en çok `adet`). `kiraci` yalnız testlerde. */
  async due(
    simdi: Date,
    kiraci: string | null,
    adet = 20,
  ): Promise<TekrarSatiri[]> {
    const { rows } = await sql<TekrarSatiri>`
      ${SECIM}
       WHERE r.status = 'active' AND r.next_run_at <= ${simdi}
         AND (${kiraci}::bigint IS NULL OR r.tenant_id = ${kiraci}::bigint)
       ORDER BY r.next_run_at, r.id
       LIMIT ${adet}
    `.execute(this.db);
    return rows;
  }

  /** Kurumun tanımları: kendi açtıkları (ya da süper yöneticide hepsi). */
  async list(
    tenantId: string,
    userId: string,
    hepsi: boolean,
  ): Promise<TekrarSatiri[]> {
    const { rows } = await sql<TekrarSatiri>`
      ${SECIM}
       WHERE r.tenant_id = ${tenantId}::bigint
         AND (${hepsi} OR r.created_by = ${userId}::bigint)
       ORDER BY (r.status = 'ended'), r.next_run_at NULLS LAST, r.id DESC
    `.execute(this.db);
    return rows;
  }

  async get(tenantId: string, id: string): Promise<TekrarSatiri | null> {
    if (!/^\d{1,18}$/.test(id)) return null;
    const { rows } = await sql<TekrarSatiri>`
      ${SECIM} WHERE r.tenant_id = ${tenantId}::bigint AND r.id = ${id}::bigint
    `.execute(this.db);
    return rows[0] ?? null;
  }

  /** Dönem gönderimleri (yeniden eskiye). */
  async waves(
    id: string,
  ): Promise<
    {
      id: string;
      name: string;
      period_no: number;
      state: string;
      opens_at: Date | null;
      closes_at: Date | null;
      recipient_ct: number;
    }[]
  > {
    const { rows } = await sql<{
      id: string;
      name: string;
      period_no: number;
      state: string;
      opens_at: Date | null;
      closes_at: Date | null;
      recipient_ct: number;
    }>`
      SELECT id::text AS id, name, period_no, state::text AS state, opens_at, closes_at, recipient_ct
        FROM dist.waves WHERE recurrence_id = ${id}::bigint ORDER BY period_no DESC
    `.execute(this.db);
    return rows;
  }

  /**
   * Dönemi ilerletir (açıldı ya da atlandı). Koşullu: `runs_done` hâlâ beklenen değerdeyse.
   * `next` null → bitti. Döner: ilerletildi mi.
   */
  async advance(
    id: string,
    beklenen: number,
    yeniSayi: number,
    next: Date | null,
    hata: string | null,
  ): Promise<boolean> {
    const { rows } = await sql`
      UPDATE dist.recurrences
         SET runs_done = ${yeniSayi}, next_run_at = ${next},
             status = CASE WHEN ${next}::timestamptz IS NULL THEN 'ended' ELSE status END,
             last_error = ${hata}, last_run_at = now(), updated_at = now()
       WHERE id = ${id}::bigint AND runs_done = ${beklenen} AND status = 'active'
      RETURNING id
    `.execute(this.db);
    return rows.length > 0;
  }

  async pause(
    trx: Kysely<DB> | null,
    id: string,
    sebep: 'manual' | 'permission' | 'survey',
  ): Promise<boolean> {
    const { rows } = await sql`
      UPDATE dist.recurrences SET status = 'paused', pause_reason = ${sebep}, updated_at = now()
       WHERE id = ${id}::bigint AND status = 'active'
      RETURNING id
    `.execute(trx ?? this.db);
    return rows.length > 0;
  }

  /** Bildirim alıcısı: tanımlayan (etkin değilse null). */
  async tanimlayan(userId: string): Promise<{
    tenantId: string;
    name: string;
    email: string | null;
  } | null> {
    const { rows } = await sql<{
      tenantId: string;
      name: string;
      email: string | null;
    }>`
      SELECT tenant_id::text AS "tenantId", name, email FROM iam.users
       WHERE id = ${userId}::bigint AND status = 'active' AND purged_at IS NULL
    `.execute(this.db);
    return rows[0] ?? null;
  }

  async resume(
    trx: Kysely<DB>,
    id: string,
    yapilan: number,
    next: Date | null,
  ): Promise<void> {
    await sql`
      UPDATE dist.recurrences
         SET status = CASE WHEN ${next}::timestamptz IS NULL THEN 'ended' ELSE 'active' END,
             pause_reason = NULL, runs_done = ${yapilan}, next_run_at = ${next}, last_error = NULL,
             updated_at = now()
       WHERE id = ${id}::bigint AND status = 'paused'
    `.execute(trx);
  }

  async end(trx: Kysely<DB>, id: string): Promise<void> {
    await sql`
      UPDATE dist.recurrences
         SET status = 'ended', pause_reason = NULL, next_run_at = NULL, updated_at = now()
       WHERE id = ${id}::bigint AND status <> 'ended'
    `.execute(trx);
  }

  /** Bitiş koşulu (G11: tanımda değişebilen tek ayar); sıradaki dönem yeniden hesaplanmış gelir. */
  async setEnd(
    trx: Kysely<DB>,
    id: string,
    endsOn: string | null,
    maxRuns: number | null,
    next: Date | null,
  ): Promise<void> {
    await sql`
      UPDATE dist.recurrences
         SET ends_on = ${endsOn}::date, max_runs = ${maxRuns}, next_run_at = ${next},
             status = CASE WHEN ${next}::timestamptz IS NULL AND status = 'active' THEN 'ended' ELSE status END,
             updated_at = now()
       WHERE id = ${id}::bigint AND status <> 'ended'
    `.execute(trx);
  }

  transaction<T>(is: (trx: Kysely<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => is(trx));
  }
}
