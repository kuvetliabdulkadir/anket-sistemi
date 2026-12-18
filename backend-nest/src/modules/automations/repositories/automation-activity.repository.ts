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
  follow_up: boolean;
}

export interface TakipSatiri {
  id: string;
  response_id: string;
  customer: string;
  last4: string | null;
  dealer: string | null;
  tx: string;
  low: boolean;
  status: 'new' | 'called' | 'resolved';
  note: string;
}

/** Takipte gösterilen puanlar: NPS 0–10, ölçek ve yıldız 1–5. */
const PUAN_TIPLERI = ['nps', 'scale5', 'star'];
/** Takipte gösterilen yorum: ilk açık uçlu metin (maskeli). */
const YORUM_TIPLERI = ['long_text', 'short_text'];

@Injectable()
export class AutomationActivityRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async events(ruleId: string): Promise<OlaySatiri[]> {
    const { rows } = await sql<OlaySatiri>`
      SELECT r.id::text AS id, r.created_at AS at, e.event_type,
             coalesce(p.first_name || ' ' || p.last_name, e.name) AS customer,
             coalesce(p.phone_last4, e.phone_last4) AS last4, du.name AS dealer,
             ${SONUC} AS result, r.skip_reason,
             EXISTS (SELECT 1 FROM dist.follow_ups f JOIN resp.responses rs ON rs.id = f.response_id
                      WHERE f.rule_id = r.rule_id AND rs.wave_id = r.wave_id) AS follow_up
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

  /**
   * Takip listesi (Faz 4 / 4.11, K17-a): "İletişime geçelim mi?" sorusuna Evet diyenler.
   * Müşteri bilgisi olaydan / kişiden; telefon yalnız son 4 hane.
   */
  async takipler(ruleId: string): Promise<TakipSatiri[]> {
    const { rows } = await sql<TakipSatiri>`
      SELECT f.id::text AS id, f.response_id::text AS response_id,
             coalesce(p.first_name || ' ' || p.last_name, e.name) AS customer,
             coalesce(p.phone_last4, e.phone_last4) AS last4, du.name AS dealer,
             e.occurred_on::text AS tx, f.low, f.status, f.note
        FROM dist.follow_ups f
        JOIN resp.responses rs ON rs.id = f.response_id
        JOIN dist.automation_runs r ON r.rule_id = f.rule_id AND r.wave_id = rs.wave_id
        JOIN dist.automation_events e ON e.id = r.event_id
        LEFT JOIN people.persons p ON p.id = rs.person_id
        LEFT JOIN org.units du ON du.id = e.dealer_unit_id
       WHERE f.rule_id = ${ruleId}::bigint
       ORDER BY f.consented_at DESC, f.id DESC
       LIMIT 500
    `.execute(this.db);
    return rows;
  }

  /** Takipteki cevapların puanları (soru sırasıyla). */
  async takipPuanlari(
    cevaplar: string[],
  ): Promise<
    { response_id: string; text: string; type: string; value: number }[]
  > {
    if (!cevaplar.length) return [];
    const { rows } = await sql<{
      response_id: string;
      text: string;
      type: string;
      value: number;
    }>`
      SELECT a.response_id::text AS response_id, q.text, q.type::text AS type, a.value_num::float AS value
        FROM resp.answers a JOIN survey.questions q ON q.id = a.question_id
       WHERE a.response_id = ANY(${cevaplar}::uuid[]) AND a.value_num IS NOT NULL
         AND q.type::text = ANY(${PUAN_TIPLERI}::text[])
       ORDER BY q.sort
    `.execute(this.db);
    return rows;
  }

  /** Cevap başına ilk açık uçlu yorum (maskeli). */
  async takipYorumlari(cevaplar: string[]): Promise<Map<string, string>> {
    if (!cevaplar.length) return new Map();
    const { rows } = await sql<{ response_id: string; text: string }>`
      SELECT DISTINCT ON (c.response_id) c.response_id::text AS response_id, c.text_masked AS text
        FROM resp.comments c JOIN survey.questions q ON q.id = c.question_id
       WHERE c.response_id = ANY(${cevaplar}::uuid[]) AND q.type::text = ANY(${YORUM_TIPLERI}::text[])
       ORDER BY c.response_id, q.sort, c.id
    `.execute(this.db);
    return new Map(rows.map((r) => [r.response_id, r.text]));
  }

  /** Durum / not günceller; satır bu kurala ait değilse false. */
  async takipGuncelle(
    ruleId: string,
    rowId: string,
    userId: string,
    patch: { status?: string; note?: string },
  ): Promise<boolean> {
    const { rows } = await sql<{ id: string }>`
      UPDATE dist.follow_ups
         SET status = COALESCE(${patch.status ?? null}, status),
             note = COALESCE(${patch.note ?? null}, note),
             updated_by = ${userId}::bigint, updated_at = now()
       WHERE id = ${rowId}::bigint AND rule_id = ${ruleId}::bigint
      RETURNING id::text AS id
    `.execute(this.db);
    return rows.length > 0;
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
         -- Anonim gönderimde yanıtlayan listelenmez: tek kişilik gönderimde kimliği verirdi
         AND w.privacy_mode = 'named'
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
