// Anket düzeyindeki gönderim işlemlerinin SQL'i (Faz 3 / Adım 3.7): uzat, kapat, planı iptal, hatırlat.
// Ankette son gün kolonu yok: işlemler anketin gönderimlerine uygulanır.
import { Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import type { DB } from '../../../db/types.generated.js';

export interface AcikGonderim {
  id: string;
  state: 'scheduled' | 'sending';
  privacy_mode: string;
  closes_at: Date | null;
}

@Injectable()
export class SurveyDispatchRepository {
  /** Anketi kilitler; kişinin değilse null. */
  async lockSurvey(
    trx: Kysely<DB>,
    tenantId: string,
    userId: string,
    id: string,
  ): Promise<{ state: string; title: string } | null> {
    if (!/^\d{1,18}$/.test(id)) return null;
    const { rows } = await sql<{ state: string; title: string }>`
      SELECT state::text AS state, title FROM survey.surveys
       WHERE id = ${id}::bigint AND tenant_id = ${tenantId}::bigint AND owner_id = ${userId}::bigint
         AND deleted_at IS NULL
       FOR UPDATE
    `.execute(trx);
    return rows[0] ?? null;
  }

  /** Planlı ve süren gönderimler (kilitli). */
  async openWaves(trx: Kysely<DB>, surveyId: string): Promise<AcikGonderim[]> {
    const { rows } = await sql<AcikGonderim>`
      SELECT id::text AS id, state::text AS state, privacy_mode::text AS privacy_mode, closes_at
        FROM dist.waves WHERE survey_id = ${surveyId}::bigint AND state IN ('scheduled', 'sending')
       ORDER BY id FOR UPDATE
    `.execute(trx);
    return rows;
  }

  /** Süren gönderimlerin son günü ileri alınır (kısaltılmaz). Döner: uzatılan gönderimler. */
  async extend(
    trx: Kysely<DB>,
    surveyId: string,
    deadline: Date,
  ): Promise<string[]> {
    const { rows } = await sql<{ id: string }>`
      UPDATE dist.waves SET closes_at = ${deadline}, updated_at = now()
       WHERE survey_id = ${surveyId}::bigint AND state = 'sending' AND closes_at < ${deadline}
      RETURNING id::text AS id
    `.execute(trx);
    return rows.map((r) => r.id);
  }

  /** Erken bitir: süren gönderimler biter (kuyruk silinir, doldurmayan "süresi doldu"), anket biter. */
  async close(trx: Kysely<DB>, surveyId: string): Promise<void> {
    await sql`
      DELETE FROM dist.messages m USING dist.invitations i, dist.waves w
       WHERE m.invitation_id = i.id AND i.wave_id = w.id AND w.survey_id = ${surveyId}::bigint
         AND w.state = 'sending' AND m.state = 'queued'
    `.execute(trx);
    await sql`
      UPDATE dist.invitations i SET progress_state = 'expired', expired_at = now()
        FROM dist.waves w
       WHERE i.wave_id = w.id AND w.survey_id = ${surveyId}::bigint AND w.state = 'sending'
         AND i.progress_state <> 'completed'
    `.execute(trx);
    await sql`
      UPDATE dist.waves SET state = 'completed', closes_at = now(), updated_at = now()
       WHERE survey_id = ${surveyId}::bigint AND state = 'sending'
    `.execute(trx);
    await sql`UPDATE survey.surveys SET state = 'closed' WHERE id = ${surveyId}::bigint`.execute(
      trx,
    );
  }
}
