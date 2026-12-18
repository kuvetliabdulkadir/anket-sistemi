// Zamanlayıcının SQL'i. Her iş tek bir koşullu UPDATE (ya da satır kilidi) ile yapılır:
// iki zamanlayıcı aynı anda çalışsa bile aynı gönderim iki kez başlamaz, aynı mesaj iki kez
// kuyruğa girmez (idem_key tekil). Bu yüzden ayrı bir kilit (advisory lock) gerekmiyor.
//
// `simdi` dışarıdan verilir (testler saati ileri alabilsin); `kiraci` yalnız testlerde.
import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import {
  DAVET_KANALLARI,
  TAKIP_KANALLARI,
  davetKuyrukta,
} from '../../messaging/lib/queue-sql.js';

/** Kuyruğa giriş kanalı: yalnız SMS kuralında SMS, diğerlerinde önce WhatsApp denenir (5.9). */

@Injectable()
export class SchedulerRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async purgePendingPhotos(simdi: Date, kiraci: string | null) {
    await sql`DELETE FROM resp.photos p USING dist.invitations i, dist.waves w
      WHERE p.invitation_id=i.id AND i.wave_id=w.id AND p.expires_at <= ${simdi}
        AND (${kiraci}::bigint IS NULL OR w.tenant_id=${kiraci})`.execute(this.db);
  }

  /**
   * Başlama saati gelen planlı gönderimleri başlatır: gönderim "gönderiliyor", anket "aktif"
   * olur, her davet için davet mesajı kuyruğa girer. Tek sorgu = tek işlem.
   * Kanal: gönderimin sırasında adresi olan ilk kanal (all modda her biri); uygun mu kararı
   * gönderirken (lib/channel-choice.ts engelSebebi, sıradaki kanala geçiş).
   */
  async startDue(
    simdi: Date,
    kiraci: string | null,
  ): Promise<{ waves: number; messages: number }> {
    const { rows } = await sql<{ waves: number; messages: number }>`
      WITH basla AS (
        UPDATE dist.waves SET state = 'sending', updated_at = now()
         WHERE state = 'scheduled' AND opens_at <= ${simdi}
           AND (${kiraci}::bigint IS NULL OR tenant_id = ${kiraci}::bigint)
        RETURNING id, survey_id, channel_order, send_mode),
      anket AS (
        UPDATE survey.surveys s SET state = 'live'
          FROM basla b WHERE s.id = b.survey_id AND s.state = 'scheduled'
        RETURNING s.id),
      mesaj AS (
        INSERT INTO dist.messages (invitation_id, kind, channel, to_bidx, idem_key)
        SELECT i.id, 'invite', k.kanal, k.adres, 'invite:' || i.id || k.anahtar_eki
          FROM basla b
          JOIN dist.invitations i ON i.wave_id = b.id
          JOIN people.persons p ON p.id = i.person_id
          ${DAVET_KANALLARI('b', 'p')}
        ON CONFLICT (idem_key) DO NOTHING
        RETURNING 1)
      SELECT (SELECT count(*) FROM basla)::int AS waves,
             (SELECT count(*) FROM mesaj)::int AS messages,
             (SELECT count(*) FROM anket)::int AS surveys
    `.execute(this.db);
    return rows[0]!;
  }

  /**
   * Son günü geçen gönderimleri kapatır: gönderim "bitti", kuyruktaki mesajlar silinir,
   * doldurulmamış davetler "süresi doldu" olur. Anketin açık başka gönderimi kalmadıysa
   * anket de "bitti" olur.
   */
  async closeExpired(
    simdi: Date,
    kiraci: string | null,
  ): Promise<{ waves: number; surveys: number }> {
    await this.purgePendingPhotos(simdi, kiraci);
    const { rows } = await sql<{ waves: number; surveys: number }>`
      WITH bitti AS (
        -- Son gün geçtiyse ya da davet edilen HERKES anketi tamamladıysa gönderim kendiliğinden biter.
        -- closes_at: erken bitende şimdiye çekilir (normal bitişte zaten geçmiştir, değişmez).
        UPDATE dist.waves w SET state = 'completed', closes_at = LEAST(w.closes_at, ${simdi}), updated_at = now()
         WHERE w.state = 'sending'
           AND (${kiraci}::bigint IS NULL OR w.tenant_id = ${kiraci}::bigint)
           AND (w.closes_at <= ${simdi}
                OR (EXISTS (SELECT 1 FROM dist.invitations i WHERE i.wave_id = w.id)
                    AND NOT EXISTS (SELECT 1 FROM dist.invitations i
                                     WHERE i.wave_id = w.id AND i.progress_state <> 'completed')))
        RETURNING w.id, w.survey_id),
      sil AS (
        DELETE FROM dist.messages m USING dist.invitations i, bitti b
         WHERE m.invitation_id = i.id AND i.wave_id = b.id AND m.state = 'queued'
        RETURNING 1),
      dolan AS (
        UPDATE dist.invitations i SET progress_state = 'expired', expired_at = ${simdi}
          FROM bitti b WHERE i.wave_id = b.id AND i.progress_state <> 'completed'
        RETURNING 1),
      kapat AS (
        -- CTE'ler aynı anlık görüntüyü görür: "bitti"deki gönderimler hâlâ "sending" görünür,
        -- bu yüzden açık gönderim ararken onlar ayrıca dışlanır.
        UPDATE survey.surveys s SET state = 'closed'
          FROM (SELECT DISTINCT survey_id FROM bitti) b
         WHERE s.id = b.survey_id AND s.state = 'live'
           AND NOT EXISTS (
             SELECT 1 FROM dist.waves w
              WHERE w.survey_id = s.id AND w.state IN ('scheduled', 'sending')
                AND w.id NOT IN (SELECT id FROM bitti))
           -- Faz 6 (K12): etkin tekrarlaması olan anket kapanmaz; sonraki dönem başlayabilsin
           AND NOT EXISTS (
             SELECT 1 FROM dist.recurrences rc
              WHERE rc.survey_id = s.id AND rc.status = 'active')
           -- K13: etkin otomatik kuralı olan anket de kapanmaz; tek kişilik gönderimler bitse de
           -- sonraki olaylar gelmeye devam eder
           AND NOT EXISTS (
             SELECT 1 FROM dist.automation_rules ar
              WHERE ar.survey_id = s.id AND ar.status = 'active')
        RETURNING 1)
      SELECT (SELECT count(*) FROM bitti)::int AS waves,
             (SELECT count(*) FROM kapat)::int AS surveys,
             (SELECT count(*) FROM sil)::int AS dropped,
             (SELECT count(*) FROM dolan)::int AS expired
    `.execute(this.db);
    return rows[0]!;
  }

  /** Hatırlatma adayı: isimli, açık, hatırlatması olan gönderimler (K6: anonimde yok). */
  async reminderCandidates(
    simdi: Date,
    kiraci: string | null,
  ): Promise<string[]> {
    const { rows } = await sql<{ id: string }>`
      SELECT id::text AS id FROM dist.waves
       WHERE state = 'sending' AND privacy_mode = 'named'
         AND reminder_max > 0 AND reminder_every_days > 0
         AND opens_at + make_interval(days => reminder_every_days) <= ${simdi}
         AND closes_at > ${simdi}
         AND (${kiraci}::bigint IS NULL OR tenant_id = ${kiraci}::bigint)
    `.execute(this.db);
    return rows.map((r) => r.id);
  }

  /**
   * Bir gönderimin hatırlatması vadesi geldiyse kuyruğa koyar. Gönderim satırı kilitlenir:
   * iki zamanlayıcı aynı turu iki kez gönderemez.
   *
   * Kural (K6): tur n, başlangıç + n·gün saatinde. "Şimdi hatırlat" da hak sayar (toplam ≤ en çok).
   * Sunucu kapalı kaldıysa kaçan turlar topluca gitmez: o anki tur için bir kez gönderilir.
   * Alıcı: doldurmamış ve süresi dolmamış davetliler (güncel adresi olan kanaldan). Döner: alıcı sayısı ya da null.
   */
  async queueReminder(dalgaId: string, simdi: Date): Promise<number | null> {
    return this.db.transaction().execute(async (trx) => {
      const { rows } = await sql<{
        vadesi: number;
        giden: number;
        son: Date | null;
        opens_at: Date;
        every: number;
      }>`
        SELECT least(w.reminder_max,
                     floor(extract(epoch FROM ${simdi}::timestamptz - w.opens_at) / (w.reminder_every_days * 86400)))::int AS vadesi,
               (SELECT count(*) FROM dist.wave_reminders r WHERE r.wave_id = w.id)::int AS giden,
               (SELECT max(sent_at) FROM dist.wave_reminders r WHERE r.wave_id = w.id) AS son,
               w.opens_at, w.reminder_every_days AS every, w.reminder_max
          FROM dist.waves w
         WHERE w.id = ${dalgaId}::bigint AND w.state = 'sending'
         FOR UPDATE
      `.execute(trx);
      const w = rows[0];
      if (!w || w.vadesi < 1 || w.giden >= w.vadesi) return null;
      // Bu turun saati: başlangıç + vadesi·gün. O saatten sonra zaten hatırlatma gittiyse bekle.
      const turSaati = new Date(
        w.opens_at.getTime() + w.vadesi * w.every * 86_400_000,
      );
      if (w.son && w.son >= turSaati) return null;
      const tur = w.giden + 1;

      // Kanal kişinin güncel bilgisine göre; daveti hiç ulaşmamışa ilk davet metni (TAKIP_KANALLARI)
      const mesaj = await sql<{ invitation_id: string; kind: string }>`
        INSERT INTO dist.messages (invitation_id, kind, channel, to_bidx, idem_key)
        SELECT i.id, tt.tur, k.kanal, k.adres, 'reminder:' || i.id || ':' || ${tur}::int || k.anahtar_eki
          FROM dist.invitations i
          ${TAKIP_KANALLARI('i')}
         WHERE i.wave_id = ${dalgaId}::bigint
           AND i.progress_state NOT IN ('completed', 'expired')
        ON CONFLICT (idem_key) DO NOTHING
        RETURNING invitation_id::text, kind
      `.execute(trx);
      await davetKuyrukta(trx, mesaj.rows);
      // all modda bir kişiye birden fazla kanal: alıcı bir kez sayılır
      const ids = [...new Set(mesaj.rows.map((r) => r.invitation_id))];
      if (ids.length) {
        await sql`
          UPDATE dist.invitations SET reminders_sent = reminders_sent + 1
           WHERE id = ANY(${ids}::bigint[])
        `.execute(trx);
      }
      await sql`
        INSERT INTO dist.wave_reminders (wave_id, kind, recipient_ct, sent_at)
        VALUES (${dalgaId}::bigint, 'auto', ${ids.length}, ${simdi})
      `.execute(trx);
      return ids.length;
    });
  }
}
