// Gönderim eylemlerinin SQL'i (Faz 3 / Adım 3.6): durdur, uzat, şimdi hatırlat, tekrar dene,
// planlıyı iptal, taslağı sil. Hepsi servisin açtığı işlem (trx) içinde, gönderim satırı kilitliyken.
import { Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import type { DB } from '../../../db/types.generated.js';
import { TAKIP_KANALLARI, davetKuyrukta } from '../../messaging/lib/queue-sql.js';

/** Hatırlatma tavanı (otomatik + elle): şema reminder_max 0–3 (K6). */
export const HATIRLATMA_TAVANI = 3;
/** "Şimdi hatırlat" iki kez arka arkaya basılınca ikinci SMS gitmesin: son hatırlatmadan sonra bekleme (dk). */
export const HATIRLATMA_ARALIGI_DK = 10;

@Injectable()
export class WaveActionsRepository {
  /** Satırı kilitler ve durumunu döner; kişinin değilse null. */
  async lock(
    trx: Kysely<DB>,
    tenantId: string,
    userId: string,
    id: string,
  ): Promise<{
    state: string;
    privacy_mode: string;
    closes_at: Date | null;
    survey_id: string;
    name: string;
  } | null> {
    if (!/^\d{1,18}$/.test(id)) return null;
    const { rows } = await sql<{
      state: string;
      privacy_mode: string;
      closes_at: Date | null;
      survey_id: string;
      name: string;
    }>`
      SELECT state::text AS state, privacy_mode::text AS privacy_mode, closes_at, survey_id::text AS survey_id, name
        FROM dist.waves
       WHERE id = ${id}::bigint AND tenant_id = ${tenantId}::bigint AND created_by = ${userId}::bigint
       FOR UPDATE
    `.execute(trx);
    return rows[0] ?? null;
  }

  /** Anketin açık başka gönderimi kalmadıysa anket "bitti" (zamanlayıcıyla aynı kural). */
  private async anketiKapat(trx: Kysely<DB>, surveyId: string): Promise<void> {
    await sql`
      UPDATE survey.surveys s SET state = 'closed'
       WHERE s.id = ${surveyId}::bigint AND s.state = 'live'
         AND NOT EXISTS (SELECT 1 FROM dist.waves w WHERE w.survey_id = s.id AND w.state IN ('scheduled', 'sending'))
    `.execute(trx);
  }

  /** Durdur: gönderilmemiş mesajlar silinir, gönderim kapanır. */
  async stop(trx: Kysely<DB>, id: string, surveyId: string): Promise<void> {
    await sql`
      DELETE FROM dist.messages m USING dist.invitations i
       WHERE m.invitation_id = i.id AND i.wave_id = ${id}::bigint AND m.state = 'queued'
    `.execute(trx);
    await sql`
      UPDATE dist.waves SET state = 'stopped', stopped_at = now(), updated_at = now() WHERE id = ${id}::bigint
    `.execute(trx);
    await this.anketiKapat(trx, surveyId);
  }

  /**
   * Uzat: son gün ileri alınır. Bitmiş gönderim yeniden açılır: "süresi doldu" davetler eski
   * durumlarına döner (başlamış / açmış / hiç açmamış), anket bitmişse yeniden aktif olur.
   */
  async extend(
    trx: Kysely<DB>,
    id: string,
    surveyId: string,
    endAt: Date,
  ): Promise<void> {
    await sql`
      UPDATE dist.waves SET closes_at = ${endAt}, updated_at = now(),
             state = CASE WHEN state = 'completed' THEN 'sending'::dist.wave_state ELSE state END
       WHERE id = ${id}::bigint
    `.execute(trx);
    await sql`
      UPDATE dist.invitations
         SET progress_state = CASE WHEN started_at IS NOT NULL THEN 'started'::dist.progress_state
                                   WHEN opened_at IS NOT NULL THEN 'opened'::dist.progress_state
                                   ELSE 'none'::dist.progress_state END,
             expired_at = NULL
       WHERE wave_id = ${id}::bigint AND progress_state = 'expired'
    `.execute(trx);
    await sql`UPDATE survey.surveys SET state = 'live' WHERE id = ${surveyId}::bigint AND state = 'closed'`.execute(
      trx,
    );
  }

  /**
   * Uzatma bildirimi (Faz 5 / 5.8, Faz 3 K15): isimli gönderimde doldurmamış davetlilere tek mesaj
   * ({son_tarih} yeni tarih); kanal kişinin güncel bilgisine göre (TAKIP_KANALLARI), davet hiç
   * ulaşmadıysa ilk davet metniyle. Hatırlatma HAKKINDAN SAYILMAZ: reminders_sent ve wave_reminders
   * artmaz. Anahtar uzatmanın yeni tarihine bağlı: aynı uzatma iki kez kaydedilse de ikinci mesaj
   * gitmez. Döner: kuyruğa giren kişi sayısı.
   */
  async notifyExtension(
    trx: Kysely<DB>,
    waveIds: readonly string[],
    endAt: Date,
  ): Promise<number> {
    if (!waveIds.length) return 0;
    const damga = Math.floor(endAt.getTime() / 1000);
    const r = await sql<{ invitation_id: string; kind: string }>`
      INSERT INTO dist.messages (invitation_id, kind, channel, to_bidx, idem_key)
      SELECT i.id, tt.tur, k.kanal, k.adres, 'extend:' || i.id || ':' || ${damga}::bigint || k.anahtar_eki
        FROM dist.invitations i
        ${TAKIP_KANALLARI('i')}
       WHERE i.wave_id = ANY(${[...waveIds]}::bigint[]) AND tw.privacy_mode = 'named'
         AND i.progress_state NOT IN ('completed', 'expired')
      ON CONFLICT (idem_key) DO NOTHING
      RETURNING invitation_id::text, kind
    `.execute(trx);
    await davetKuyrukta(trx, r.rows);
    return new Set(r.rows.map((x) => x.invitation_id)).size;
  }

  /** Şimdiye kadar giden hatırlatma sayısı (otomatik + elle). */
  async reminderCount(trx: Kysely<DB>, id: string): Promise<number> {
    const { rows } = await sql<{ n: number }>`
      SELECT count(*)::int AS n FROM dist.wave_reminders WHERE wave_id = ${id}::bigint
    `.execute(trx);
    return rows[0]?.n ?? 0;
  }

  /** Son hatırlatmanın üzerinden geçen dakika; hiç yoksa null. */
  async minutesSinceReminder(
    trx: Kysely<DB>,
    id: string,
  ): Promise<number | null> {
    const { rows } = await sql<{ dk: number | null }>`
      SELECT extract(epoch FROM now() - max(sent_at)) / 60 AS dk
        FROM dist.wave_reminders WHERE wave_id = ${id}::bigint
    `.execute(trx);
    const dk = rows[0]?.dk;
    return dk == null ? null : Number(dk);
  }

  /**
   * "Şimdi hatırlat": doldurmamış davetlilere kişinin güncel bilgisine göre seçilen kanaldan mesaj
   * (TAKIP_KANALLARI; daveti hiç ulaşmamışa ilk davet metni). Döner: alıcı sayısı.
   */
  async remind(
    trx: Kysely<DB>,
    id: string,
    userId: string,
    tur: number,
  ): Promise<number> {
    const { rows } = await sql<{ invitation_id: string; kind: string }>`
      INSERT INTO dist.messages (invitation_id, kind, channel, to_bidx, idem_key)
      SELECT i.id, tt.tur, k.kanal, k.adres, 'reminder:' || i.id || ':' || ${tur}::int || k.anahtar_eki
        FROM dist.invitations i
        ${TAKIP_KANALLARI('i')}
       WHERE i.wave_id = ${id}::bigint AND i.progress_state NOT IN ('completed', 'expired')
      ON CONFLICT (idem_key) DO NOTHING
      RETURNING invitation_id::text, kind
    `.execute(trx);
    await davetKuyrukta(trx, rows);
    // all modda bir kişiye birden fazla kanal: kişi bir kez sayılır
    const ids = [...new Set(rows.map((r) => r.invitation_id))];
    if (ids.length) {
      await sql`UPDATE dist.invitations SET reminders_sent = reminders_sent + 1 WHERE id = ANY(${ids}::bigint[])`.execute(
        trx,
      );
    }
    await sql`
      INSERT INTO dist.wave_reminders (wave_id, kind, recipient_ct, sent_by)
      VALUES (${id}::bigint, 'manual', ${ids.length}, ${userId}::bigint)
    `.execute(trx);
    return ids.length;
  }

  /**
   * Yeniden gönder: seçilen kişilerin daveti ulaşmadıysa (başarısız) mesaj kişinin GÜNCEL bilgisiyle
   * yeniden kuyruğa girer (düzeltilen e-posta / numara, sonradan verilen izin). Sebep fark etmez:
   * hâlâ geçersiz adres ya da izinsizlik gönderirken yine elenir (ücret doğmaz). Anahtar son başarısız
   * mesaja bağlı: çift basış ikinci mesaj üretmez; kuyrukta mesajı olan davet atlanır.
   * Döner: kuyruğa giren kişi sayısı.
   */
  async retry(
    trx: Kysely<DB>,
    id: string,
    personIds: readonly string[],
  ): Promise<number> {
    if (!personIds.length) return 0;
    const { rows } = await sql<{ invitation_id: string }>`
      INSERT INTO dist.messages (invitation_id, kind, channel, to_bidx, idem_key, retry_of)
      SELECT i.id, tt.tur, k.kanal, k.adres, 'resend:' || son.id || k.anahtar_eki, son.id
        FROM dist.invitations i
        JOIN LATERAL (SELECT id FROM dist.messages
                       WHERE invitation_id = i.id AND state = 'failed'
                       ORDER BY id DESC LIMIT 1) son ON true
        ${TAKIP_KANALLARI('i')}
       WHERE i.wave_id = ${id}::bigint AND i.person_id = ANY(${personIds}::bigint[])
         AND i.delivery_state = 'failed' AND i.progress_state NOT IN ('completed', 'expired')
         AND NOT EXISTS (SELECT 1 FROM dist.messages q WHERE q.invitation_id = i.id AND q.state = 'queued')
      ON CONFLICT DO NOTHING
      RETURNING invitation_id::text
    `.execute(trx);
    const ids = [...new Set(rows.map((r) => r.invitation_id))];
    if (ids.length) {
      await sql`UPDATE dist.invitations SET delivery_state = 'queued' WHERE id = ANY(${ids}::bigint[])`.execute(
        trx,
      );
    }
    return ids.length;
  }

  /** Planlıyı iptal: gönderim taslağa döner, davetleri silinir (hiç mesaj gitmedi). Anket yayında kalır (K4). */
  async cancel(trx: Kysely<DB>, id: string): Promise<void> {
    await sql`DELETE FROM dist.invitations WHERE wave_id = ${id}::bigint`.execute(
      trx,
    );
    await sql`
      UPDATE dist.waves SET state = 'draft', recipient_ct = 0, updated_at = now() WHERE id = ${id}::bigint
    `.execute(trx);
  }

  /** Taslağı sil. */
  async remove(trx: Kysely<DB>, id: string): Promise<void> {
    await sql`DELETE FROM dist.invitations WHERE wave_id = ${id}::bigint`.execute(
      trx,
    );
    await sql`DELETE FROM dist.waves WHERE id = ${id}::bigint AND state = 'draft'`.execute(
      trx,
    );
  }
}
