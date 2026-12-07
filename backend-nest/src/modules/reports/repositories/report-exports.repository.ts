// Dışa aktarma kaydı (Faz 4 / 4.8, K9). Dosya tarayıcıda üretilir; burada yalnız kim, hangi
// raporun hangi parçalarını hangi biçimde istedi tutulur. Kayıt ve denetim satırı tek işlemde.
import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import { AuditService } from '../../../audit/audit.service.js';
import { raporErisimSql } from '../lib/report-access.js';

export interface IsSatiri {
  id: string;
  surveyId: string;
  title: string;
  format: 'xlsx' | 'pdf';
  parts: string[];
  waveId: string | null;
  raw: boolean;
  state: string;
  createdAt: Date;
}

export interface YeniIs {
  tenantId: string;
  userId: string;
  surveyId: string;
  format: 'xlsx' | 'pdf';
  parts: string[];
  /** seçili kaynak (gönderim ya da "kural-<id>"); kayıtta kapsam olarak durur */
  waveId: string | null;
  raw: boolean;
  ip: string | null;
  meta: Record<string, unknown>;
}

@Injectable()
export class ReportExportsRepository {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  async olustur(x: YeniIs): Promise<string> {
    return this.db.transaction().execute(async (trx) => {
      const dalga = x.waveId && /^\d+$/.test(x.waveId) ? x.waveId : null;
      const { rows } = await sql<{ id: string }>`
        INSERT INTO report.exports (tenant_id, requested_by, survey_id, wave_id, format, scope, parts, raw, state)
        VALUES (${x.tenantId}::bigint, ${x.userId}::bigint, ${x.surveyId}::bigint, ${dalga}::bigint, ${x.format},
                ${JSON.stringify({ source: x.waveId })}::jsonb, ${x.parts}::text[], ${x.raw}, 'ready')
        RETURNING id::text AS id
      `.execute(trx);
      const id = rows[0]!.id;
      await this.audit.append(trx, {
        tenantId: x.tenantId,
        actorId: x.userId,
        action: 'report.exported',
        subjectType: 'survey',
        subjectId: x.surveyId,
        meta: { export: id, ...x.meta },
        ip: x.ip,
      });
      return id;
    });
  }

  /** Yalnız isteyen kişinin kendi işi. */
  async bul(
    tenantId: string,
    userId: string,
    id: string,
  ): Promise<IsSatiri | null> {
    const { rows } = await sql<IsSatiri>`
      SELECT e.id::text AS id, e.survey_id::text AS "surveyId", s.title, e.format, e.parts,
             e.scope->>'source' AS "waveId", e.raw, e.state, e.created_at AS "createdAt"
        FROM report.exports e JOIN survey.surveys s ON s.id = e.survey_id
       WHERE e.tenant_id = ${tenantId}::bigint AND e.requested_by = ${userId}::bigint AND e.id = ${id}::bigint
         AND ${raporErisimSql({ userId, sistem: false }, sql`e.survey_id`)}
    `.execute(this.db);
    return rows[0] ?? null;
  }
}
