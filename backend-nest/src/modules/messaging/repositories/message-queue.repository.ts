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
import type { Kanal } from '../lib/channel-choice.js';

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
  last_name: string;
  /** kişinin birimi (yer tutucu {birim}) */
  unit_name: string | null;
  /** daveti açan olay (otomatik kural): işlem tarihi GG.AA.YYYY, alan değerleri ve alan türleri; olay yoksa null */
  event_date: string | null;
  event_attributes: Record<string, string | number> | null;
  event_kinds: Record<string, string> | null;
  phone_enc: Buffer | null;
  sms_ok: boolean;
  person_active: boolean;
  survey_title: string;
  body: string | null; // SMS: özel metin ya da şablon; yoksa varsayılan metin
  suppression: string | null; // SMS kara listesindeyse sebebi
  // --- Kanal (5.9; çok kanallı 27 Kasım) ---
  channel: Kanal;
  /** gönderimin kanal sırası ve modu (053) */
  channel_order: string[];
  send_mode: 'sequential' | 'all';
  /** kişinin adres indeksleri: kanal değişince to_bidx bunlardan biri olur */
  phone_bidx: Buffer | null;
  email_bidx: Buffer | null;
  email_ok: boolean;
  /** şifreli e-posta (e-posta kanalında açılır) ve kurum adı (posta başlığı) */
  email_enc: Buffer | null;
  /** abonelik bağlantısı kişiye bağlı (4. adım) */
  person_id: string;
  /** e-posta şablonu (5. adım): gönderiminki ya da kurum varsayılanı; yoksa yerleşik metin */
  email_subject: string | null;
  email_body: string | null;
  company_name: string | null;
  /** kurumun düzenlediği yerleşik davet/hatırlatma metinleri (sys.settings 'messages.builtin'); yoksa null */
  builtin: unknown;
  /** e-posta engel listesi sebebi (invalid_email …) */
  email_suppression: string | null;
  wa_ok: boolean;
  /** Ayarlar → WhatsApp açık mı (sys.settings 'whatsapp.enabled'). */
  wa_enabled: boolean;
  /** Kurumun Meta hesabı kayıtlı mı (yoksa üretimde WhatsApp kullanılmaz, 5.11). */
  wa_account: boolean;
  /** Onaylı WhatsApp şablonu: gönderimin kendi şablonu ya da kurumun varsayılanı. */
  wa_template_name: string | null;
  wa_lang: string | null;
  /** Süresi dolmamış WhatsApp engeli varsa sebebi (not_on_whatsapp …). */
  wa_suppression: string | null;
}

/** Kuyruk mesajının bütün bağlamı (kişi, gönderim, şablon, engeller); kaynak `alinan a` CTE'si. */
const KUYRUK_SECIMI = sql`
      SELECT a.id::text AS id, a.kind, a.attempts, a.idem_key, a.to_bidx,
             w.tenant_id::text AS tenant_id,
             i.id::text AS invitation_id, i.token_ver, i.progress_state::text AS progress_state,
             w.state::text AS wave_state, w.closes_at,
             p.first_name, p.last_name, p.phone_enc, p.sms_ok, (p.status = 'active') AS person_active,
             s.title AS survey_title,
             (SELECT un.name FROM org.units un WHERE un.id = p.unit_id) AS unit_name,
             ev.event_date, ev.attributes AS event_attributes,
             CASE WHEN ev.attributes IS NOT NULL THEN (SELECT jsonb_object_agg(ef.code, ef.kind)
                    FROM dist.event_fields ef WHERE ef.tenant_id = w.tenant_id AND ef.in_messages) END AS event_kinds,
             CASE WHEN a.kind = 'invite' AND w.sms_text IS NOT NULL THEN w.sms_text
                  ELSE coalesce(CASE WHEN t.channel = 'sms' THEN t.body END, d.body) END AS body,
             sp.reason AS suppression,
             a.channel::text AS channel, w.channel_order, w.send_mode, p.wa_ok,
             p.phone_bidx, p.email_bidx, p.email_ok, spe.reason AS email_suppression, p.email_enc,
             p.id::text AS person_id,
             (SELECT cs.value #>> '{}' FROM sys.settings cs
               WHERE cs.tenant_id = w.tenant_id AND cs.key = 'general.company_name') AS company_name,
             (SELECT bs.value FROM sys.settings bs
               WHERE bs.tenant_id = w.tenant_id AND bs.key = 'messages.builtin') AS builtin,
             coalesce(ws.value = 'true'::jsonb, false) AS wa_enabled,
             EXISTS (SELECT 1 FROM dist.channel_accounts ca
                      WHERE ca.tenant_id = w.tenant_id AND ca.channel = 'whatsapp' AND ca.provider = 'meta'
                        AND ca.is_default AND ca.status = 'active') AS wa_account,
             wt.wa_template_name, wt.wa_lang,
             -- gönderimde (ya da kuralda) düzenlenen davet e-postası şablonu ezer; hatırlatma şablonla gider
             CASE WHEN a.kind = 'invite' AND w.email_subject IS NOT NULL AND w.email_body IS NOT NULL
                  THEN w.email_subject ELSE et.subject END AS email_subject,
             CASE WHEN a.kind = 'invite' AND w.email_subject IS NOT NULL AND w.email_body IS NOT NULL
                  THEN w.email_body ELSE et.body END AS email_body,
             spw.reason AS wa_suppression
        FROM alinan a
        JOIN dist.invitations i ON i.id = a.invitation_id
        JOIN dist.waves w ON w.id = i.wave_id
        JOIN survey.surveys s ON s.id = w.survey_id
        JOIN people.persons p ON p.id = i.person_id
        -- otomatik kuralın tek kişilik gönderiminde daveti açan olay (yoksa boş)
        LEFT JOIN LATERAL (
               SELECT to_char(e.occurred_on, 'DD.MM.YYYY') AS event_date, e.attributes
                 FROM dist.automation_runs ar JOIN dist.automation_events e ON e.id = ar.event_id
                WHERE ar.wave_id = w.id AND ar.person_id = p.id
                LIMIT 1) ev ON true
        LEFT JOIN dist.message_templates t
               ON t.id = CASE a.kind WHEN 'invite' THEN w.invite_template_id ELSE w.reminder_template_id END
              AND t.status = 'active'
        LEFT JOIN LATERAL (
               SELECT body FROM dist.message_templates
                WHERE tenant_id = w.tenant_id AND channel = 'sms' AND kind = a.kind
                  AND is_default AND status = 'active'
                LIMIT 1) d ON true
        LEFT JOIN dist.suppressions sp
               ON sp.tenant_id = w.tenant_id AND sp.channel = 'sms' AND sp.to_bidx = p.phone_bidx
              AND (sp.expires_at IS NULL OR sp.expires_at > now())
        -- WhatsApp: açık mı, onaylı şablon, engel. Şablon: gönderimin seçtiği (davette wa_template_id,
        -- eskiden invite_template_id WhatsApp ise o) — seçilmişse YALNIZ o (onaysızsa WhatsApp yok,
        -- varsayılana sessizce düşülmez); seçilmemişse kurum varsayılanı.
        LEFT JOIN sys.settings ws ON ws.tenant_id = w.tenant_id AND ws.key = 'whatsapp.enabled'
        LEFT JOIN LATERAL (
               SELECT x.wa_template_name, x.wa_lang FROM dist.message_templates x
                WHERE x.tenant_id = w.tenant_id AND x.channel = 'whatsapp' AND x.kind = a.kind
                  AND x.status = 'active' AND x.wa_approval = 'approved' AND x.wa_template_name IS NOT NULL
                  AND x.id = coalesce(
                        CASE WHEN a.kind = 'invite' THEN w.wa_template_id END,
                        CASE WHEN t.channel = 'whatsapp' THEN t.id END,
                        (SELECT xd.id FROM dist.message_templates xd
                          WHERE xd.tenant_id = w.tenant_id AND xd.channel = 'whatsapp' AND xd.kind = a.kind
                            AND xd.is_default AND xd.status = 'active' LIMIT 1))
                LIMIT 1) wt ON true
        -- E-posta şablonu: davette gönderimin seçtiği, yoksa (ve hatırlatmada) kurum varsayılanı
        LEFT JOIN LATERAL (
               SELECT y.subject, y.body FROM dist.message_templates y
                WHERE y.tenant_id = w.tenant_id AND y.channel = 'email' AND y.kind = a.kind AND y.status = 'active'
                  AND y.id = coalesce(
                        CASE WHEN a.kind = 'invite' THEN w.email_template_id END,
                        (SELECT yd.id FROM dist.message_templates yd
                          WHERE yd.tenant_id = w.tenant_id AND yd.channel = 'email' AND yd.kind = a.kind
                            AND yd.is_default AND yd.status = 'active' LIMIT 1))
                LIMIT 1) et ON true
        LEFT JOIN dist.suppressions spw
               ON spw.tenant_id = w.tenant_id AND spw.channel = 'whatsapp' AND spw.to_bidx = p.phone_bidx
              AND (spw.expires_at IS NULL OR spw.expires_at > now())
        LEFT JOIN dist.suppressions spe
               ON spe.tenant_id = w.tenant_id AND spe.channel = 'email' AND spe.to_bidx = p.email_bidx
              AND (spe.expires_at IS NULL OR spe.expires_at > now())`;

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
      ${KUYRUK_SECIMI}
       ORDER BY a.next_attempt_at, a.id
    `.execute(this.db);
    return rows;
  }

  /** Tek mesajın bağlamı, kuyruktan almadan (webhook: sonradan gelen "gitmedi" bildirimi). */
  async tekMesaj(id: string): Promise<KuyrukMesaji | null> {
    const { rows } = await sql<KuyrukMesaji>`
      WITH alinan AS (SELECT * FROM dist.messages WHERE id = ${id}::bigint)
      ${KUYRUK_SECIMI}
    `.execute(this.db);
    return rows[0] ?? null;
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
    /** SMS parça sayısı; WhatsApp'ta null */
    segments: number | null,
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
  async markFailed(
    m: KuyrukMesaji,
    sebep: string,
    { yedek, emailSkipped }: { yedek?: { kanal: Kanal; hedef: Buffer }; emailSkipped?: string | null } = {},
  ): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      await sql`
        UPDATE dist.messages SET state = 'failed', error_reason = ${sebep},
               error_code = coalesce(${emailSkipped ? 'email_skipped:' + emailSkipped : null}::text, error_code)
         WHERE id = ${m.id}::bigint
      `.execute(trx);
      // Yedek mesaj ve SMS sonucu birlikte kaydedilir. Davet yedek sonuçlanana kadar kuyrukta.
      if (yedek) await this.queueFallback(m, yedek.kanal, yedek.hedef, trx);
      else await sql`
        UPDATE dist.invitations SET delivery_state = 'failed'
         WHERE id = ${m.invitation_id}::bigint AND delivery_state = 'queued'
      `.execute(trx);
      if (sebep === 'invalid_number' || sebep === 'invalid_email') {
        await sql`
          INSERT INTO dist.suppressions (tenant_id, channel, to_bidx, reason)
          VALUES (${m.tenant_id}::bigint, ${m.channel}::dist.channel, ${m.to_bidx}, ${sebep})
          ON CONFLICT DO NOTHING
        `.execute(trx);
      }
    });
  }

  /** Kanal uygun değil (izin / şablon / ayar; sequential): mesaj aynı satırda sıradaki kanala çevrilir. */
  async switchChannel(id: string, kanal: Kanal, toBidx: Buffer): Promise<void> {
    await sql`
      UPDATE dist.messages SET channel = ${kanal}::dist.channel, to_bidx = ${toBidx}
       WHERE id = ${id}::bigint AND state = 'queued'
    `.execute(this.db);
  }

  /** Numara WhatsApp'ta yok: `gun` gün boyunca WhatsApp denenmez (süre her seferinde yenilenir). */
  async suppressWhatsapp(m: KuyrukMesaji, gun: number): Promise<void> {
    await sql`
      INSERT INTO dist.suppressions (tenant_id, channel, to_bidx, reason, expires_at)
      VALUES (${m.tenant_id}::bigint, 'whatsapp', ${m.to_bidx}, 'not_on_whatsapp',
              now() + make_interval(days => ${gun}))
      ON CONFLICT (tenant_id, channel, to_bidx) DO UPDATE
        SET reason = EXCLUDED.reason, expires_at = EXCLUDED.expires_at, created_at = now()
        WHERE dist.suppressions.expires_at IS NOT NULL
    `.execute(this.db);
  }

  /** Gönderim sonrası kalıcı hata (sequential) → aynı davet sıradaki kanaldan (retry_of ile bağlı; idem_key tekil). */
  async queueFallback(
    m: KuyrukMesaji,
    kanal: Kanal,
    toBidx: Buffer,
    db: Database = this.db,
  ): Promise<void> {
    await sql`
      INSERT INTO dist.messages (invitation_id, kind, channel, to_bidx, idem_key, retry_of)
      VALUES (${m.invitation_id}::bigint, ${m.kind}, ${kanal}::dist.channel, ${toBidx},
              ${`${m.idem_key}:${kanal}`}, ${m.id}::bigint)
      ON CONFLICT DO NOTHING
    `.execute(db);
  }

  /**
   * Kişinin GÜNCEL WhatsApp izni. claim() izni turun başında okur; tur 50 mesaja kadar sürer ve
   * arada gelen "DUR" (webhook) o turdaki eski bilgiyi değiştirmez. Göndermeden hemen önce sorulur.
   */
  async waIzni(personId: string): Promise<boolean> {
    const { rows } = await sql<{ wa_ok: boolean }>`
      SELECT wa_ok FROM people.persons WHERE id = ${personId}::bigint
    `.execute(this.db);
    return rows[0]?.wa_ok ?? false;
  }

  /** Artık gönderilmeyecek mesaj (gönderim durdu, anket dolduruldu) kuyruktan silinir. */
  async drop(id: string): Promise<void> {
    await sql`DELETE FROM dist.messages WHERE id = ${id}::bigint AND state = 'queued'`.execute(
      this.db,
    );
  }
}
