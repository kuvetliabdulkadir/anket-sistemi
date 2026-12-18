import type { Scope } from '../../auth/lib/scope.js';
import { kisiKapsamSql } from '../../auth/lib/scope-sql.js';
// Gönderimler ekranının okuma SQL'i (Faz 3 / Adım 3.6): liste, detay, başarısızlar, alıcılar, teslimler.
// Erişim: yalnız kişinin KENDİ gönderimleri (created_by), sahte API ile aynı (K2).
// Teslim sayıları davetlerin delivery_state'inden; "okundu" iletildi sayılır, ayrıca da sayılır
// (yalnız WhatsApp okundu bildirir, webhook 6/8).
import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import type { DalgaSatiri, WaveStatus } from '../lib/wave-view.js';

const ID = /^\d{1,18}$/;

/** Ortak SELECT: gönderim + anket adı + davet sayıları. */
const DALGA_SELECT = sql`
  SELECT w.id::text AS id, w.name, w.survey_id::text AS survey_id, s.title AS survey_title,
         w.state::text AS state, w.privacy_mode::text AS privacy_mode, w.min_group, w.recipient_ct,
         w.opens_at, w.closes_at, w.stopped_at, w.updated_at, w.sms_text, w.email_subject, w.email_body, w.channel_order, w.send_mode,
         w.recurrence_id::text AS recurrence_id, w.period_no,
         w.reminder_every_days, w.reminder_max,
         coalesce(i.queued, 0)::int AS queued, coalesce(i.sent, 0)::int AS sent,
         coalesce(i.delivered, 0)::int AS delivered, coalesce(i.read, 0)::int AS read,
         coalesce(i.failed, 0)::int AS failed, coalesce(i.completed, 0)::int AS completed
    FROM dist.waves w
    JOIN survey.surveys s ON s.id = w.survey_id
    LEFT JOIN LATERAL (
      SELECT count(*) FILTER (WHERE delivery_state = 'queued') AS queued,
             count(*) FILTER (WHERE delivery_state = 'sent') AS sent,
             count(*) FILTER (WHERE delivery_state IN ('delivered', 'read')) AS delivered,
             count(*) FILTER (WHERE delivery_state = 'read') AS read,
             count(*) FILTER (WHERE delivery_state = 'failed') AS failed,
             count(*) FILTER (WHERE progress_state = 'completed') AS completed
        FROM dist.invitations WHERE wave_id = w.id) i ON true`;

export interface KisiSatiri {
  person_id: string;
  name: string;
  unit: string;
  delivery_state: string;
  progress_state: string;
}

@Injectable()
export class WaveReadRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async list(
    tenantId: string,
    userId: string,
    f: { status?: WaveStatus; surveyId?: string; since?: Date },
  ): Promise<DalgaSatiri[]> {
    const { rows } = await sql<DalgaSatiri>`
      ${DALGA_SELECT}
       WHERE w.tenant_id = ${tenantId}::bigint AND w.created_by = ${userId}::bigint
         AND w.automation_rule_id IS NULL -- otomasyonun tek kişilik gönderimleri listede yok (3.11)
         AND (${f.status ?? null}::text IS NULL OR w.state::text = ${f.status ?? null})
         AND (${f.surveyId ?? null}::bigint IS NULL OR w.survey_id = ${f.surveyId ?? null}::bigint)
         AND (${f.since ?? null}::timestamptz IS NULL OR w.state = 'draft' OR w.opens_at >= ${f.since ?? null})
       ORDER BY (w.state = 'draft') DESC, w.opens_at DESC NULLS FIRST, w.id DESC
    `.execute(this.db);
    return rows;
  }

  /** Süzgeç için: gönderimi olan anketler. */
  async surveysWithWaves(
    tenantId: string,
    userId: string,
  ): Promise<{ id: string; title: string }[]> {
    const { rows } = await sql<{ id: string; title: string }>`
      SELECT DISTINCT s.id::text AS id, s.title
        FROM dist.waves w JOIN survey.surveys s ON s.id = w.survey_id
       WHERE w.tenant_id = ${tenantId}::bigint AND w.created_by = ${userId}::bigint
         AND w.automation_rule_id IS NULL -- otomasyonun tek kişilik gönderimleri listede yok (3.11)
       ORDER BY s.title
    `.execute(this.db);
    return rows;
  }

  async one(
    tenantId: string,
    userId: string,
    id: string,
  ): Promise<DalgaSatiri | null> {
    if (!ID.test(id)) return null;
    const { rows } = await sql<DalgaSatiri>`
      ${DALGA_SELECT}
       WHERE w.id = ${id}::bigint AND w.tenant_id = ${tenantId}::bigint AND w.created_by = ${userId}::bigint
    `.execute(this.db);
    return rows[0] ?? null;
  }

  /**
   * Kanal başına davet mesajları (çok kanallı 8. adım): yedek mesajlar (retry_of) dahil, her mesaj
   * kendi kanalında sayılır. Toplu sayı; kişi bilgisi yok (anonimde de güvenli).
   */
  async byChannel(
    id: string,
  ): Promise<
    {
      channel: string;
      queued: number;
      sent: number;
      delivered: number;
      read: number;
      failed: number;
    }[]
  > {
    const { rows } = await sql<{
      channel: string;
      queued: number;
      sent: number;
      delivered: number;
      read: number;
      failed: number;
    }>`
      SELECT m.channel::text AS channel,
             count(*) FILTER (WHERE m.state = 'queued')::int AS queued,
             count(*) FILTER (WHERE m.state IN ('sent', 'delivered', 'read'))::int AS sent,
             count(*) FILTER (WHERE m.state IN ('delivered', 'read'))::int AS delivered,
             count(*) FILTER (WHERE m.state = 'read')::int AS read,
             count(*) FILTER (WHERE m.state = 'failed')::int AS failed
        FROM dist.messages m JOIN dist.invitations i ON i.id = m.invitation_id
       WHERE i.wave_id = ${id}::bigint AND m.kind = 'invite'
       GROUP BY m.channel
    `.execute(this.db);
    return rows;
  }

  async reminders(id: string): Promise<{ at: Date; count: number }[]> {
    const { rows } = await sql<{ at: Date; count: number }>`
      SELECT sent_at AS at, recipient_ct AS count FROM dist.wave_reminders
       WHERE wave_id = ${id}::bigint ORDER BY sent_at
    `.execute(this.db);
    return rows;
  }

  /** Gün başına tamamlanan (yalnız isimli gönderimde çağrılır). */
  async dailyCompleted(id: string): Promise<Map<string, number>> {
    const { rows } = await sql<{ gun: string; n: number }>`
      SELECT to_char(submitted_on, 'YYYY-MM-DD') AS gun, count(*)::int AS n
        FROM resp.responses WHERE wave_id = ${id}::bigint AND NOT is_test
       GROUP BY submitted_on
    `.execute(this.db);
    return new Map(rows.map((r) => [r.gun, r.n]));
  }

  /** Her davetin SON mesajı başarısızsa listede; "tekrar denendi" = ondan açılmış mesaj var. */
  async failed(id: string, scope: Scope | null): Promise<
    {
      person_id: string;
      name: string;
      phone_last4: string | null;
      email_enc: Buffer | null;
      error_reason: string | null;
      error_code: string | null;
      channel: string;
      retried: boolean;
    }[]
  > {
    const { rows } = await sql<{
      person_id: string;
      name: string;
      phone_last4: string | null;
      email_enc: Buffer | null;
      error_reason: string | null;
      error_code: string | null;
      channel: string;
      retried: boolean;
    }>`
      SELECT p.id::text AS person_id, p.first_name || ' ' || p.last_name AS name, p.phone_last4,
             CASE WHEN m.channel = 'email' AND ${scope ? kisiKapsamSql(scope) : sql`FALSE`}
                  THEN p.email_enc END AS email_enc,
             m.error_reason, m.error_code, m.channel, EXISTS (SELECT 1 FROM dist.messages r WHERE r.retry_of = m.id) AS retried
        FROM dist.invitations i
        JOIN people.persons p ON p.id = i.person_id
        LEFT JOIN org.units cu ON cu.id = p.unit_id
        JOIN LATERAL (SELECT * FROM dist.messages
                       WHERE invitation_id = i.id AND state = 'failed'
                       ORDER BY id DESC LIMIT 1) m ON true
       WHERE i.wave_id = ${id}::bigint AND i.delivery_state = 'failed'
       ORDER BY p.first_name, p.last_name
    `.execute(this.db);
    return rows;
  }

  /** Davetliler: ad, birim (davet anındaki), teslim ve doldurma durumu. */
  async people(id: string): Promise<KisiSatiri[]> {
    const { rows } = await sql<KisiSatiri>`
      SELECT p.id::text AS person_id, p.first_name || ' ' || p.last_name AS name, coalesce(u.name, '') AS unit,
             i.delivery_state::text AS delivery_state, i.progress_state::text AS progress_state
        FROM dist.invitations i
        JOIN people.persons p ON p.id = i.person_id
        LEFT JOIN org.units u ON u.id = i.unit_id_snap
       WHERE i.wave_id = ${id}::bigint
       ORDER BY p.first_name, p.last_name, p.id
    `.execute(this.db);
    return rows;
  }
}
