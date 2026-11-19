// Kuralın etkinliği: olay kaydı ve istatistik SQL'i (Faz 3 / 3.11d). Otomatik gönderim isimli
// olduğu için kişi adı ve kimin cevapladığı gösterilir (cevap içeriği yok).
import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import { CALISTIRMA_FROM, SONUC } from './automations.repository.js';

export interface OlaySatiri {
  id: string;
  at: Date;
  event_type: string;
  customer: string;
  last4: string | null;
  dealer: string | null;
  result: 'planned' | 'sent' | 'completed' | 'skipped';
  skip_reason: string | null;
}

@Injectable()
export class AutomationActivityRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async events(ruleId: string): Promise<OlaySatiri[]> {
    const { rows } = await sql<OlaySatiri>`
      SELECT r.id::text AS id, r.created_at AS at, e.event_type,
             coalesce(p.first_name || ' ' || p.last_name, e.name) AS customer,
             coalesce(p.phone_last4, e.phone_last4) AS last4, du.name AS dealer,
             ${SONUC} AS result, r.skip_reason
        ${CALISTIRMA_FROM}
        JOIN dist.automation_events e ON e.id = r.event_id
        LEFT JOIN people.persons p ON p.id = r.person_id
        LEFT JOIN org.units du ON du.id = e.dealer_unit_id
       WHERE r.rule_id = ${ruleId}::bigint
       ORDER BY r.created_at DESC, r.id DESC
       LIMIT 200
    `.execute(this.db);
    return rows;
  }

  async stats(ruleId: string, gun: number) {
    const { rows } = await sql<{
      queued: number;
      sent_ct: number;
      delivered: number;
      failed: number;
      sent: number;
      completed: number;
    }>`
      SELECT count(*) FILTER (WHERE x.sonuc = 'planned')::int AS queued,
             count(*) FILTER (WHERE x.sonuc IN ('sent', 'completed') AND x.ds = 'sent')::int AS sent_ct,
             count(*) FILTER (WHERE x.ds IN ('delivered', 'read'))::int AS delivered,
             count(*) FILTER (WHERE x.ds = 'failed')::int AS failed,
             count(*) FILTER (WHERE x.sonuc IN ('sent', 'completed'))::int AS sent,
             count(*) FILTER (WHERE x.sonuc = 'completed')::int AS completed
        FROM (SELECT ${SONUC} AS sonuc, i.delivery_state::text AS ds ${CALISTIRMA_FROM}
               WHERE r.rule_id = ${ruleId}::bigint AND r.skip_reason IS NULL
                 AND r.created_at >= now() - make_interval(days => ${gun})) x
    `.execute(this.db);
    const s = rows[0]!;
    const cevap = await sql<{ name: string; dealer: string | null; at: Date }>`
      SELECT p.first_name || ' ' || p.last_name AS name, du.name AS dealer, coalesce(rs.submitted_at, r.created_at) AS at
        ${CALISTIRMA_FROM}
        JOIN people.persons p ON p.id = r.person_id
        JOIN dist.automation_events e ON e.id = r.event_id
        LEFT JOIN org.units du ON du.id = e.dealer_unit_id
        LEFT JOIN resp.responses rs ON rs.wave_id = r.wave_id AND rs.person_id = r.person_id
       WHERE r.rule_id = ${ruleId}::bigint AND i.progress_state = 'completed'
         AND r.created_at >= now() - make_interval(days => ${gun})
       ORDER BY at DESC LIMIT 50
    `.execute(this.db);
    return {
      delivery: {
        queued: s.queued,
        sent: s.sent_ct,
        delivered: s.delivered,
        failed: s.failed,
      },
      sent: s.sent,
      completed: s.completed,
      responders: cevap.rows.map((r) => ({
        name: r.name,
        dealer: r.dealer ?? '—',
        at: r.at.toISOString(),
      })),
    };
  }

  async userPhone(userId: string): Promise<Buffer | null> {
    const { rows } = await sql<{
      p: Buffer | null;
    }>`SELECT phone_enc AS p FROM iam.users WHERE id = ${userId}::bigint`.execute(
      this.db,
    );
    return rows[0]?.p ?? null;
  }

  async testCountLastHour(userId: string): Promise<number> {
    const { rows } = await sql<{ n: number }>`
      SELECT count(*)::int AS n FROM dist.messages
       WHERE kind = 'test' AND user_id = ${userId}::bigint AND created_at > now() - interval '1 hour'
    `.execute(this.db);
    return rows[0]?.n ?? 0;
  }

  async logTest(v: {
    userId: string;
    toBidx: Buffer;
    idemKey: string;
    ok: boolean;
    providerMsgId?: string;
    hata?: string;
  }) {
    await sql`
      INSERT INTO dist.messages (user_id, kind, channel, to_bidx, idem_key, state, provider_msg_id, error_reason, attempts, sent_at)
      VALUES (${v.userId}::bigint, 'test', 'sms', ${v.toBidx}, ${v.idemKey}, ${v.ok ? 'sent' : 'failed'}::dist.delivery_state,
              ${v.providerMsgId ?? null}, ${v.hata ?? null}, 1, ${v.ok ? new Date() : null})
    `.execute(this.db);
  }

  async surveyTitle(surveyId: string | null): Promise<string> {
    if (!surveyId) return '';
    const { rows } = await sql<{
      t: string;
    }>`SELECT title AS t FROM survey.surveys WHERE id = ${surveyId}::bigint`.execute(
      this.db,
    );
    return rows[0]?.t ?? '';
  }
}
