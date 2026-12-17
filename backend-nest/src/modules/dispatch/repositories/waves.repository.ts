// Gönderim sihirbazının SQL'i (Faz 3 / Adım 3.5): anket bilgisi, şablonlar, gönderim + davet kaydı,
// taslak gönderim, test mesajı. Erişim sahte API ile aynı: kişi yalnız KENDİ anketini gönderir.
import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import type { DB } from '../../../db/types.generated.js';

export interface AnketSatiri {
  id: string;
  title: string;
  state: string; // draft / scheduled / live / closed / archived
  version_no: number;
  published_version_id: string | null; // gönderilecek sürüm (son yayınlanan)
  doc: { settings?: Record<string, unknown>; sections?: unknown[] } | null;
}

export interface SablonSatiri {
  id: string;
  name: string;
  kind: 'invite' | 'reminder';
  body: string;
}

/** Sihirbazdaki kanal şablonu seçeneği (WhatsApp: onaylı; e-posta: konulu). */
export interface KanalSablonu {
  id: string;
  name: string;
  is_default: boolean;
  subject: string | null;
  /** şablon gövdesi: e-postada düzenlenebilir ham metin, WhatsApp'ta onaylı şablon metni */
  body: string;
}

export interface YeniGonderim {
  tenantId: string;
  userId: string;
  surveyId: string;
  versionId: string;
  name: string;
  privacy: 'named' | 'anonymous';
  minGroup: number;
  audience: unknown;
  opens: Date;
  closes: Date;
  /** yalnız WhatsApp seçildiyse null */
  smsText: string | null;
  /** denenecek kanallar sırayla + mod (053; sihirbazdan siraSec) */
  channelOrder: string[];
  sendMode: 'sequential' | 'all';
  singleDevice: boolean;
  takeover: 'otp' | 'none';
  reminder: {
    everyDays: number;
    maxCount: number;
    templateId: string | null;
  } | null;
  personIds: string[];
  /** tekrarlayan gönderimin dönemi (Faz 6 / 6.6) */
  recurrence?: { id: string; periodNo: number };
  /** sihirbaz durumu (iptal → taslak tam açılsın); yoksa null */
  wizardState?: unknown;
  /** kanal başına davet şablonu (6. adım) */
  waTemplateId?: string | null;
  emailTemplateId?: string | null;
  /** bu gönderimde şablon yerine kullanılacak e-posta metni (ikisi birlikte ya da null) */
  emailSubject?: string | null;
  emailBody?: string | null;
}

@Injectable()
export class WavesRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  transaction<T>(is: (trx: Kysely<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => is(trx));
  }

  /** Kişinin gönderilebilecek anketleri (taslak, planlı, aktif). Taslak sihirbazda uyarıyla görünür. */
  async ownSurveys(
    tenantId: string,
    userId: string,
    surveyId?: string,
  ): Promise<AnketSatiri[]> {
    const { rows } = await sql<AnketSatiri>`
      SELECT s.id::text AS id, s.title, s.state::text AS state,
             coalesce(pv.no, dv.no) AS version_no,
             pv.id::text AS published_version_id,
             coalesce(pv.definition, dv.draft_doc) AS doc
        FROM survey.surveys s
        LEFT JOIN LATERAL (SELECT id, no, definition FROM survey.versions
                            WHERE survey_id = s.id AND state = 'published'
                            ORDER BY no DESC LIMIT 1) pv ON true
        LEFT JOIN LATERAL (SELECT no, draft_doc FROM survey.versions
                            WHERE survey_id = s.id AND state = 'draft' LIMIT 1) dv ON true
       WHERE s.tenant_id = ${tenantId}::bigint AND s.owner_id = ${userId}::bigint
         AND s.deleted_at IS NULL
         AND s.state IN ('draft', 'scheduled', 'live')
         AND (${surveyId ?? null}::bigint IS NULL OR s.id = ${surveyId ?? null}::bigint)
       ORDER BY s.id DESC
    `.execute(this.db);
    return rows;
  }

  /** SMS şablonları: kurumsal ya da kişinin kendi; varsayılan önce. */
  async templates(tenantId: string, userId: string): Promise<SablonSatiri[]> {
    const { rows } = await sql<SablonSatiri>`
      SELECT id::text AS id, name, kind, body FROM dist.message_templates
       WHERE tenant_id = ${tenantId}::bigint AND channel = 'sms' AND status = 'active'
         AND kind IN ('invite', 'reminder')
         AND (corporate OR created_by = ${userId}::bigint)
       ORDER BY is_default DESC, lower(name)
    `.execute(this.db);
    return rows;
  }

  /**
   * Kanal başına davet şablonları (6. adım): kullanıcının görebildiği (kurumsal ya da kendi), etkin
   * davet şablonları. WhatsApp'ta yalnız Meta'da onaylı olanlar (onaysızla WhatsApp hiç gitmez).
   */
  async channelTemplates(
    tenantId: string,
    userId: string,
    kanal: 'whatsapp' | 'email',
  ): Promise<KanalSablonu[]> {
    const { rows } = await sql<KanalSablonu>`
      SELECT id::text AS id, name, is_default, subject, body FROM dist.message_templates
       WHERE tenant_id = ${tenantId}::bigint AND channel = ${kanal}::dist.channel
         AND kind = 'invite' AND status = 'active'
         AND (corporate OR created_by = ${userId}::bigint)
         AND (${kanal} <> 'whatsapp' OR (wa_approval = 'approved' AND wa_template_name IS NOT NULL))
       ORDER BY is_default DESC, lower(name)
    `.execute(this.db);
    return rows;
  }

  /** Seçilen kanal şablonu bu kullanıcı için geçerli mi (listeyle aynı kural). */
  async channelTemplateOk(
    tenantId: string,
    userId: string,
    kanal: 'whatsapp' | 'email',
    id: string,
  ): Promise<KanalSablonu | null> {
    return (
      (await this.channelTemplates(tenantId, userId, kanal)).find(
        (t) => t.id === id,
      ) ?? null
    );
  }

  /** Şablon gövdesi (test e-postası için). */
  async templateBody(
    id: string,
  ): Promise<{ subject: string | null; body: string } | null> {
    const { rows } = await sql<{ subject: string | null; body: string }>`
      SELECT subject, body FROM dist.message_templates WHERE id = ${id}::bigint
    `.execute(this.db);
    return rows[0] ?? null;
  }

  async userPhone(
    userId: string,
  ): Promise<{ phone_enc: Buffer | null; phone_last4: string | null }> {
    const { rows } = await sql<{
      phone_enc: Buffer | null;
      phone_last4: string | null;
    }>`
      SELECT phone_enc, phone_last4 FROM iam.users WHERE id = ${userId}::bigint
    `.execute(this.db);
    return rows[0] ?? { phone_enc: null, phone_last4: null };
  }

  /** Kurumun düzenlediği yerleşik davet/hatırlatma metinleri (ham; yoksa undefined) */
  async builtinMessages(tenantId: string): Promise<unknown> {
    const r = await sql<{ value: unknown }>`
      SELECT value FROM sys.settings WHERE tenant_id = ${tenantId}::bigint AND key = 'messages.builtin'
    `.execute(this.db);
    return r.rows[0]?.value;
  }

  async thresholdFloor(tenantId: string): Promise<number | null> {
    const r = await sql<{ value: unknown }>`
      SELECT value FROM sys.settings WHERE tenant_id = ${tenantId}::bigint AND key = 'privacy.min_group_floor'
    `.execute(this.db);
    const n = Number(r.rows[0]?.value);
    return Number.isFinite(n) ? n : null;
  }

  /** Şablon kişinin görebildiği bir hatırlatma şablonu mu? */
  async reminderTemplateOk(
    tenantId: string,
    userId: string,
    id: string,
  ): Promise<boolean> {
    const { rows } = await sql`
      SELECT 1 FROM dist.message_templates
       WHERE id = ${id}::bigint AND tenant_id = ${tenantId}::bigint AND kind = 'reminder'
         AND channel = 'sms' AND status = 'active' AND (corporate OR created_by = ${userId}::bigint)
    `.execute(this.db);
    return rows.length > 0;
  }

  /**
   * Gönderimi ve davetleri yazar (planlı durumda; başlatmayı zamanlayıcının startDue'su yapar).
   * Davetin token özeti şimdilik rastgele yer tutucu: gerçek özet SMS giderken yazılır (3.2).
   */
  async insertWave(trx: Kysely<DB>, g: YeniGonderim): Promise<string> {
    const { rows } = await sql<{ id: string }>`
      INSERT INTO dist.waves (tenant_id, survey_id, version_id, name, privacy_mode, min_group, audience_def,
                              recipient_ct, channel_order, send_mode, reminder_template_id, opens_at, closes_at,
                              reminder_every_days, reminder_max, state, takeover_policy, single_device,
                              sms_text, created_by, recurrence_id, period_no, wizard_state,
                              wa_template_id, email_template_id, email_subject, email_body)
      VALUES (${g.tenantId}::bigint, ${g.surveyId}::bigint, ${g.versionId}::bigint, ${g.name},
              ${g.privacy}::survey.privacy_mode, ${g.minGroup}, ${JSON.stringify(g.audience)}::jsonb,
              ${g.personIds.length}, ${g.channelOrder}::text[], ${g.sendMode}, ${g.reminder?.templateId ?? null}::bigint, ${g.opens}, ${g.closes},
              ${g.reminder?.everyDays ?? null}, ${g.reminder?.maxCount ?? 0}, 'scheduled', ${g.takeover},
              ${g.singleDevice}, ${g.smsText}, ${g.userId}::bigint,
              ${g.recurrence?.id ?? null}::bigint, ${g.recurrence?.periodNo ?? null}::int,
              ${g.wizardState ? JSON.stringify(g.wizardState) : null}::jsonb,
              ${g.waTemplateId ?? null}::bigint, ${g.emailTemplateId ?? null}::bigint,
              ${g.emailSubject ?? null}, ${g.emailBody ?? null})
      RETURNING id::text AS id
    `.execute(trx);
    const dalga = rows[0]!.id;
    if (g.personIds.length) {
      // Kişiler önce kilitlenir (ID sırasıyla, kilitlenme olmasın), rol ondan sonra okunur:
      // aynı anda rol kaldıran kişi güncellemesi ya bu daveti görür ya da bunu bekletir.
      // Kilit ayrı sorguda: INSERT'in görüntüsü kilit alındıktan sonra açılmalı.
      await sql`
        SELECT 1 FROM people.persons WHERE id = ANY(${g.personIds}::bigint[]) ORDER BY id FOR SHARE
      `.execute(trx);
      await sql`
        INSERT INTO dist.invitations (wave_id, person_id, token_hash, unit_id_snap, unit_path_snap, person_type_snap)
        SELECT ${dalga}::bigint, p.id,
               sha256(convert_to('yer-tutucu:' || ${dalga} || ':' || p.id || ':' || gen_random_uuid(), 'UTF8')),
               p.unit_id, cu.path, people.primary_role(p.id)
          FROM people.persons p JOIN org.units cu ON cu.id = p.unit_id
         WHERE p.id = ANY(${g.personIds}::bigint[])
      `.execute(trx);
    }
    return dalga;
  }

  /** Taslaktan başlatıldıysa taslak silinir (yalnız kişinin kendi taslağı). */
  async deleteDraft(
    trx: Kysely<DB>,
    tenantId: string,
    userId: string,
    id: string,
  ): Promise<void> {
    await sql`
      DELETE FROM dist.waves
       WHERE id = ${id}::bigint AND tenant_id = ${tenantId}::bigint AND created_by = ${userId}::bigint
         AND state = 'draft'
    `.execute(trx);
  }

  /* ---------- taslak ---------- */

  async getDraft(
    tenantId: string,
    userId: string,
    id: string,
  ): Promise<{ id: string; state: unknown } | null> {
    if (!/^\d{1,18}$/.test(id)) return null;
    const { rows } = await sql<{ id: string; state: unknown }>`
      SELECT id::text AS id,
             -- planlıyken iptal edilen gönderimin sihirbaz durumu yok: anket ve ad yeter (sahte API ile aynı)
             coalesce(wizard_state, jsonb_build_object('surveyId', survey_id::text, 'name', name)) AS state
        FROM dist.waves
       WHERE id = ${id}::bigint AND tenant_id = ${tenantId}::bigint AND created_by = ${userId}::bigint
         AND state = 'draft'
    `.execute(this.db);
    return rows[0] ?? null;
  }

  /** Var olan taslağı günceller; yoksa null (servis yenisini açar). */
  async updateDraft(
    tenantId: string,
    userId: string,
    id: string,
    v: { surveyId: string; name: string; state: unknown },
  ): Promise<boolean> {
    if (!/^\d{1,18}$/.test(id)) return false;
    const r = await sql`
      UPDATE dist.waves SET survey_id = ${v.surveyId}::bigint, name = ${v.name},
             wizard_state = ${JSON.stringify(v.state)}::jsonb, updated_at = now()
       WHERE id = ${id}::bigint AND tenant_id = ${tenantId}::bigint AND created_by = ${userId}::bigint
         AND state = 'draft'
    `.execute(this.db);
    return Number(r.numAffectedRows ?? 0) > 0;
  }

  async insertDraft(
    tenantId: string,
    userId: string,
    v: { surveyId: string; name: string; privacy: string; state: unknown },
  ): Promise<string> {
    const { rows } = await sql<{ id: string }>`
      INSERT INTO dist.waves (tenant_id, survey_id, name, privacy_mode, state, wizard_state, created_by)
      VALUES (${tenantId}::bigint, ${v.surveyId}::bigint, ${v.name}, ${v.privacy}::survey.privacy_mode,
              'draft', ${JSON.stringify(v.state)}::jsonb, ${userId}::bigint)
      RETURNING id::text AS id
    `.execute(this.db);
    return rows[0]!.id;
  }

  /* ---------- test SMS'i ---------- */

  /** Son bir saatte kişinin gönderdiği test SMS'i sayısı (kötüye kullanım sınırı). */
  async testCountLastHour(userId: string): Promise<number> {
    const { rows } = await sql<{ n: number }>`
      SELECT count(*)::int AS n FROM dist.messages
       WHERE kind = 'test' AND user_id = ${userId}::bigint AND created_at > now() - interval '1 hour'
    `.execute(this.db);
    return rows[0]?.n ?? 0;
  }

  /** Test mesajının kaydı (metin saklanmaz). Sonuçlara karışmaz: daveti yok. */
  async insertTestMessage(v: {
    userId: string;
    /** sms (varsayılan) ya da email (test e-postası) */
    channel?: 'sms' | 'email';
    toBidx: Buffer;
    idemKey: string;
    sonuc: { providerMsgId: string; segments: number } | { hata: string };
  }): Promise<void> {
    const basarili = 'providerMsgId' in v.sonuc;
    await sql`
      INSERT INTO dist.messages (user_id, kind, channel, to_bidx, idem_key, state, provider_msg_id,
                                 segments, error_reason, attempts, sent_at)
      VALUES (${v.userId}::bigint, 'test', ${v.channel ?? 'sms'}::dist.channel, ${v.toBidx}, ${v.idemKey},
              ${basarili ? 'sent' : 'failed'}::dist.delivery_state,
              ${basarili ? (v.sonuc as { providerMsgId: string }).providerMsgId : null},
              ${basarili ? (v.sonuc as { segments: number }).segments : null},
              ${basarili ? null : (v.sonuc as { hata: string }).hata}, 1, ${basarili ? new Date() : null})
    `.execute(this.db);
  }
}
