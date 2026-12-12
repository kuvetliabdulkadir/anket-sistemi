import { sql, type Kysely } from 'kysely';
import type { DB } from '../../db/types.generated.js';

export const DEFAULT_QUOTA_MIB = 1024;
export const PHOTO_QUOTA = 'photo.quota_mib';
export const PHOTO_DAYS = 'retention.photo_days';

export async function lockPhotoPolicy(trx: Kysely<DB>, tenant: string) {
  await sql`SELECT pg_advisory_xact_lock(hashtextextended('photos:' || ${tenant}::text, 0))`.execute(trx);
}

export async function photoPolicy(db: Kysely<DB>, tenant: string) {
  const { rows } = await sql<{quotaMiB:number; retentionDays:number; usedBytes:number}>`
    SELECT COALESCE((SELECT value::int FROM sys.settings WHERE tenant_id=${tenant} AND key=${PHOTO_QUOTA}), ${DEFAULT_QUOTA_MIB}::int) AS "quotaMiB",
      COALESCE((SELECT value::int FROM sys.settings WHERE tenant_id=${tenant} AND key=${PHOTO_DAYS}),0) AS "retentionDays",
      COALESCE(sum(octet_length(p.image)+octet_length(p.thumb)),0)::float8 AS "usedBytes"
    FROM resp.photos p
    JOIN survey.questions q ON q.id=p.question_id
    JOIN survey.versions v ON v.id=q.version_id
    JOIN survey.surveys s ON s.id=v.survey_id
    WHERE s.tenant_id=${tenant}
  `.execute(db);
  return rows[0]!;
}
