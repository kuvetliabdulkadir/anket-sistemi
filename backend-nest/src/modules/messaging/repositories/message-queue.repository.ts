// Mesaj kuyruğunun SQL'i. Kuyruk ayrı tablo değil: dist.messages'ta state = 'queued' satırlar.
//
// Çift gönderim olmaması için:
//   - Alma (claim) FOR UPDATE SKIP LOCKED ile: iki işleyici aynı satırı alamaz.
//   - Alınan satırın next_attempt_at'i 10 dk ileri atılır (kira). İşleyici gönderip sonucu
//     yazamadan çökerse mesaj 10 dk sonra yeniden denenir — tek kalan çift gönderim riski bu
//     (sağlayıcıya idem_key "ref" olarak gider; destekliyorsa orada da engellenir).
import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';

/** Gönderim için gereken her şey; metin ve link burada üretilir, saklanmaz. */
export interface KuyrukMesaji {
  id: string;
  kind: 'invite' | 'reminder';
  attempts: number;
  idem_key: string;
  to_bidx: Buffer;
  tenant_id: string;
  invitation_id: string;
  token_ver: number;
  progress_state: string;
  wave_state: string;
  closes_at: Date | null;
  first_name: string;
  phone_enc: Buffer | null;
  sms_ok: boolean;
  person_active: boolean;
  survey_title: string;
  body: string | null; // özel metin ya da şablon; yoksa varsayılan metin
  suppression: string | null; // kara listedeyse sebebi
}

/** Kira süresi: alınıp sonucu yazılmayan mesaj bu kadar sonra yeniden denenir. */
const KIRA = sql`interval '10 minutes'`;

@Injectable()
export class MessageQueueRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** Zamanı gelmiş en çok `adet` mesajı alır, deneme sayısını artırır. `kiraci` verilirse yalnız o kurum. */
  async claim(
    adet: number,
    kiraci: string | null = null,
  ): Promise<KuyrukMesaji[]> {
    const { rows } = await sql<KuyrukMesaji>`
      WITH alinan AS (
        UPDATE dist.messages m
           SET attempts = m.attempts + 1, next_attempt_at = now() + ${KIRA}
         WHERE m.id IN (
           SELECT q.id FROM dist.messages q
             JOIN dist.invitations qi ON qi.id = q.invitation_id
             JOIN dist.waves qw ON qw.id = qi.wave_id
            WHERE q.state = 'queued' AND q.next_attempt_at <= now() AND q.kind IN ('invite', 'reminder')
              AND (${kiraci}::bigint IS NULL OR qw.tenant_id = ${kiraci}::bigint)
            ORDER BY q.next_attempt_at, q.id
            LIMIT ${adet}
            FOR UPDATE OF q SKIP LOCKED)
        RETURNING m.*)
      SELECT a.id::text AS id, a.kind, a.attempts, a.idem_key, a.to_bidx,
             w.tenant_id::text AS tenant_id,
             i.id::text AS invitation_id, i.token_ver, i.progress_state::text AS progress_state,
             w.state::text AS wave_state, w.closes_at,
             p.first_name, p.phone_enc, p.sms_ok, (p.status = 'active') AS person_active,
             s.title AS survey_title,
             CASE WHEN a.kind = 'invite' AND w.sms_text IS NOT NULL THEN w.sms_text
                  ELSE coalesce(t.body, d.body) END AS body,
             sp.reason AS suppression
        FROM alinan a
        JOIN dist.invitations i ON i.id = a.invitation_id
        JOIN dist.waves w ON w.id = i.wave_id
        JOIN survey.surveys s ON s.id = w.survey_id
        JOIN people.persons p ON p.id = i.person_id
        LEFT JOIN dist.message_templates t
               ON t.id = CASE a.kind WHEN 'invite' THEN w.invite_template_id ELSE w.reminder_template_id END
              AND t.status = 'active'
        LEFT JOIN LATERAL (
               SELECT body FROM dist.message_templates
                WHERE tenant_id = w.tenant_id AND channel = 'sms' AND kind = a.kind
                  AND is_default AND status = 'active'
                LIMIT 1) d ON true
        LEFT JOIN dist.suppressions sp
               ON sp.tenant_id = w.tenant_id AND sp.channel = 'sms' AND sp.to_bidx = a.to_bidx
       ORDER BY a.next_attempt_at, a.id
    `.execute(this.db);
    return rows;
  }

  /** Linkin özeti gönderimden ÖNCE yazılır: SMS gittiğinde link zaten geçerli olsun. */
  async setTokenHash(
    davetId: string,
    surum: number,
    ozet: Buffer,
  ): Promise<void> {
    await sql`
      UPDATE dist.invitations SET token_hash = ${ozet}
       WHERE id = ${davetId}::bigint AND token_ver = ${surum}
    `.execute(this.db);
  }

  async markSent(
    id: string,
    davetId: string,
    providerMsgId: string,
    segments: number,
    /** gönderen kanal hesabı (5.5 iletildi raporu bununla sorulur); sahte / .env'de null */
    accountId: string | null = null,
  ): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      await sql`
        UPDATE dist.messages
           SET state = 'sent', sent_at = now(), provider_msg_id = ${providerMsgId},
               segments = ${segments}, error_code = NULL,
               channel_account_id = ${accountId}::bigint
         WHERE id = ${id}::bigint
      `.execute(trx);
      // İletildi/okundu bilgisi geriye düşmesin: yalnız kuyrukta ya da başarısızsa güncellenir.
      await sql`
        UPDATE dist.invitations SET delivery_state = 'sent'
         WHERE id = ${davetId}::bigint AND delivery_state IN ('queued', 'failed')
      `.execute(trx);
    });
  }

  /** Geçici hata: sonraki deneme zamanına ertelenir. */
  async postpone(id: string, beklemeMs: number, hata: string): Promise<void> {
    await sql`
      UPDATE dist.messages
         SET next_attempt_at = now() + make_interval(secs => ${beklemeMs / 1000}), error_code = ${hata}
       WHERE id = ${id}::bigint
    `.execute(this.db);
  }

  /** Kalıcı hata. Geçersiz numara kara listeye alınır: bir daha denenmez. */
  async markFailed(m: KuyrukMesaji, sebep: string): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      await sql`
        UPDATE dist.messages SET state = 'failed', error_reason = ${sebep}
         WHERE id = ${m.id}::bigint
      `.execute(trx);
      await sql`
        UPDATE dist.invitations SET delivery_state = 'failed'
         WHERE id = ${m.invitation_id}::bigint AND delivery_state = 'queued'
      `.execute(trx);
      if (sebep === 'invalid_number') {
        await sql`
          INSERT INTO dist.suppressions (tenant_id, channel, to_bidx, reason)
          VALUES (${m.tenant_id}::bigint, 'sms', ${m.to_bidx}, 'invalid_number')
          ON CONFLICT DO NOTHING
        `.execute(trx);
      }
    });
  }

  /** Artık gönderilmeyecek mesaj (gönderim durdu, anket dolduruldu) kuyruktan silinir. */
  async drop(id: string): Promise<void> {
    await sql`DELETE FROM dist.messages WHERE id = ${id}::bigint AND state = 'queued'`.execute(
      this.db,
    );
  }
}
