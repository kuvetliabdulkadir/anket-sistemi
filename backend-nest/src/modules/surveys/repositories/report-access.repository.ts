// Rapor erişimi SQL'i (göç 075): anketin erişim modu ve "raporu görebilecekler" listesi.
// Aday = kurumdaki etkin, girişi olan, rapor görme izni (paket ya da özel izin) bulunan kullanıcı.
// Listeye yazmadan önce her kimlik aday sorgusundan geçer: başka kurum ya da izinsiz kişi eklenemez
// (tablodaki tetikleyici kurum ayrımını ayrıca korur).
import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import type { DB } from '../../../db/types.generated.js';

export interface ErisimAnketi {
  ownerId: string;
  mode: 'standard' | 'restricted';
}

export interface Izleyici {
  id: string;
  name: string;
  email: string | null;
}

@Injectable()
export class ReportAccessRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** trx verilirse satır kilitlenir: aynı anda devir ya da başka değişiklik araya giremez. */
  async anket(tenantId: string, id: string, trx?: Kysely<DB>): Promise<ErisimAnketi | null> {
    const { rows } = await sql<ErisimAnketi>`
      SELECT owner_id::text AS "ownerId", report_access AS mode FROM survey.surveys
       WHERE tenant_id = ${tenantId}::bigint AND id = ${id}::bigint AND deleted_at IS NULL
      ${trx ? sql`FOR UPDATE` : sql``}
    `.execute(trx ?? this.db);
    return rows[0] ?? null;
  }

  async izleyiciler(surveyId: string): Promise<Izleyici[]> {
    const { rows } = await sql<Izleyici>`
      SELECT u.id::text AS id, u.name, u.email FROM survey.report_viewers v JOIN iam.users u ON u.id = v.user_id
       WHERE v.survey_id = ${surveyId}::bigint ORDER BY u.name, u.id
    `.execute(this.db);
    return rows;
  }

  /** Adaylar: ada göre arama (q) ya da verilen kimliklerin doğrulaması (ids). Sahip hariç. */
  async adaylar(
    tenantId: string,
    ownerId: string,
    f: { q?: string; ids?: string[]; limit: number },
  ): Promise<Izleyici[]> {
    const arama = f.q?.trim() ? `%${f.q.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
    const { rows } = await sql<Izleyici>`
      SELECT u.id::text AS id, u.name, u.email FROM iam.users u
       WHERE u.tenant_id = ${tenantId}::bigint AND u.id <> ${ownerId}::bigint
         AND u.status = 'active' AND u.password IS NOT NULL AND u.purged_at IS NULL
         ${f.ids ? sql`AND u.id = ANY(${f.ids}::bigint[])` : sql``}
         ${arama ? sql`AND (u.name ILIKE ${arama} OR u.email ILIKE ${arama})` : sql``}
         AND (u.is_super_admin OR (
               (EXISTS (SELECT 1 FROM iam.role_assignments ra
                         JOIN iam.roles r ON r.id = ra.role_id AND r.status = 'active'
                         JOIN iam.role_permissions rp ON rp.role_id = r.id
                         JOIN iam.permissions p ON p.id = rp.permission_id AND p.name = 'report.view'
                        WHERE ra.user_id = u.id AND (ra.expires_at IS NULL OR ra.expires_at > now()))
                OR EXISTS (SELECT 1 FROM iam.special_grants sg JOIN iam.permissions p ON p.id = sg.permission_id
                            WHERE sg.user_id = u.id AND sg.mode = 'add' AND p.name = 'report.view'
                              AND (sg.expires_at IS NULL OR sg.expires_at > now())))
               AND NOT EXISTS (SELECT 1 FROM iam.special_grants sg JOIN iam.permissions p ON p.id = sg.permission_id
                                WHERE sg.user_id = u.id AND sg.mode = 'remove' AND p.name = 'report.view'
                                  AND (sg.expires_at IS NULL OR sg.expires_at > now()))))
       ORDER BY u.name, u.id LIMIT ${f.limit}
    `.execute(this.db);
    return rows;
  }

  /** Modu ve listeyi yazar; eklenen ve çıkarılan kimlikleri döner. */
  async yaz(
    trx: Kysely<DB>,
    v: { surveyId: string; mode: string; viewerIds: string[]; by: string },
  ): Promise<{ added: string[]; removed: string[] }> {
    await sql`UPDATE survey.surveys SET report_access = ${v.mode} WHERE id = ${v.surveyId}::bigint`.execute(trx);
    const silinen = await sql<{ id: string }>`
      DELETE FROM survey.report_viewers
       WHERE survey_id = ${v.surveyId}::bigint AND NOT (user_id = ANY(${v.viewerIds}::bigint[]))
      RETURNING user_id::text AS id
    `.execute(trx);
    const eklenen = v.viewerIds.length
      ? await sql<{ id: string }>`
          INSERT INTO survey.report_viewers (survey_id, user_id, added_by)
          SELECT ${v.surveyId}::bigint, x, ${v.by}::bigint FROM unnest(${v.viewerIds}::bigint[]) x
          ON CONFLICT (survey_id, user_id) DO NOTHING
          RETURNING user_id::text AS id
        `.execute(trx)
      : { rows: [] };
    return { added: eklenen.rows.map((r) => r.id), removed: silinen.rows.map((r) => r.id) };
  }

  transaction<T>(is: (trx: Kysely<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => is(trx));
  }
}
