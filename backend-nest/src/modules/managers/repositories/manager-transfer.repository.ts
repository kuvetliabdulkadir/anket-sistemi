// Anket devrinin SQL'i (Faz 2 kapanışı, 19 Kasım). Kurallar manager-transfer.service.ts'te.
// Devredilen: kişinin silinmemiş anketleri (survey.surveys.owner_id). Gönderimlerin ayrı sahibi
// yok, anketin sahibine bağlı; otomatik gönderim kuralları da anketle birlikte geçer. Devir geçmişi ayrı tabloda değil, işlem günlüğünde
// (audit.log, action 'manager.surveysTransfer', meta: fromId, toId, from, to, count).
import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import type { DB } from '../../../db/types.generated.js';

export interface TransferRow {
  at: Date;
  from: string;
  to: string;
  count: number;
}

/** Devralabilecek aday: aktif (parolasını kurmuş), pasif değil. İzin kontrolü serviste. */
export interface CandidateRow {
  id: string;
  name: string;
  is_admin: boolean;
}

/** Kapsam satırı: unit_path NULL = tüm kurum. */
export interface ScopeRow {
  user_id: string;
  unit_path: string | null;
  include_descendants: boolean;
}

@Injectable()
export class ManagerTransferRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  transaction<T>(is: (trx: Kysely<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => is(trx));
  }

  /** Toplam ve yayında (live) anket sayısı. */
  async counts(tenantId: string, ownerId: string, db: Kysely<DB> = this.db): Promise<{ total: number; active: number }> {
    const r = await sql<{ total: number; active: number }>`
      SELECT count(*)::int AS total, count(*) FILTER (WHERE state = 'live')::int AS active
        FROM survey.surveys
       WHERE tenant_id = ${tenantId} AND owner_id = ${ownerId} AND deleted_at IS NULL`.execute(db);
    return r.rows[0] ?? { total: 0, active: 0 };
  }

  /** Kişinin devrettiği ya da devraldığı anketler, en yeni önce. */
  async history(tenantId: string, userId: string): Promise<TransferRow[]> {
    const r = await sql<TransferRow>`
      SELECT created_at AS at, meta->>'from' AS "from", meta->>'to' AS "to", (meta->>'count')::int AS count
        FROM audit.log
       WHERE tenant_id = ${tenantId} AND action = 'manager.surveysTransfer'
         AND (meta->>'fromId' = ${userId} OR meta->>'toId' = ${userId})
       ORDER BY id DESC
       LIMIT 50`.execute(this.db);
    return r.rows;
  }

  async candidates(tenantId: string, exceptId: string): Promise<CandidateRow[]> {
    const r = await sql<CandidateRow>`
      SELECT id::text AS id, name, is_super_admin AS is_admin
        FROM iam.users
       WHERE tenant_id = ${tenantId} AND id <> ${exceptId}
         AND status = 'active' AND password IS NOT NULL AND purged_at IS NULL
       ORDER BY name`.execute(this.db);
    return r.rows;
  }

  async scopes(userIds: readonly string[]): Promise<ScopeRow[]> {
    const ids = userIds.filter((x) => /^\d+$/.test(x));
    if (ids.length === 0) return [];
    const r = await sql<ScopeRow>`
      SELECT user_id::text AS user_id, unit_path::text AS unit_path, include_descendants
        FROM iam.role_assignments
       WHERE user_id = ANY(${ids}::bigint[])`.execute(this.db);
    return r.rows;
  }

  /**
   * Anketlerin sahibini değiştirir; kaç anket geçtiğini döner. Bu anketlerin otomatik gönderim
   * kuralları da yeni sahibe geçer (karar 28 Kasım); yeni sahipte isimli gönderim izni yoksa
   * kural ilk tetiklenişte kendiliğinden duraklar (event-processor).
   */
  async move(trx: Kysely<DB>, tenantId: string, fromId: string, toId: string): Promise<number> {
    await sql`
      UPDATE dist.automation_rules k SET owner_id = ${toId}
        FROM survey.surveys s
       WHERE s.id = k.survey_id AND k.tenant_id = ${tenantId} AND k.owner_id = ${fromId}
         AND s.owner_id = ${fromId} AND s.deleted_at IS NULL`.execute(trx);
    // Rapor erişim listesi (göç 075): yönetim yeni sahibe geçer; eski sahibin erişimi kalkar,
    // yeni sahip zaten sahip olduğu için listedeki satırı gereksizdir. Diğer kişiler aynen kalır.
    await sql`
      DELETE FROM survey.report_viewers v USING survey.surveys s
       WHERE s.id = v.survey_id AND s.tenant_id = ${tenantId} AND s.owner_id = ${fromId}
         AND s.deleted_at IS NULL AND v.user_id IN (${fromId}::bigint, ${toId}::bigint)`.execute(trx);
    const r = await sql`
      UPDATE survey.surveys SET owner_id = ${toId}
       WHERE tenant_id = ${tenantId} AND owner_id = ${fromId} AND deleted_at IS NULL`.execute(trx);
    return Number(r.numAffectedRows ?? 0);
  }
}
