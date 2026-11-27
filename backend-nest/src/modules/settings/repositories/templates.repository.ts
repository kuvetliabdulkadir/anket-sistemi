// Mesaj şablonlarının SQL'i (dist.message_templates).
//
// Şablon metni yer tutucular içerir: {ad} {anket_adi} {son_tarih} {link}. Doğrulama
// serviste; burada yalnız okuma/yazma.
import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import type { DB } from '../../../db/types.generated.js';

export interface TemplateRow {
  id: string;
  name: string;
  kind: string;
  channel: string;
  body: string;
  corporate: boolean;
  is_default: boolean;
  /** WhatsApp (5.10c): Meta'daki ad, dil ve onay durumu; SMS'te null */
  wa_template_name: string | null;
  wa_lang: string;
  wa_approval: string | null;
  /** e-posta şablonunda konu; diğerlerinde null */
  subject: string | null;
  created_by: string | null;
  updated_at: Date;
  updated_by_name: string | null;
}

@Injectable()
export class TemplatesRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  transaction<T>(is: (trx: Kysely<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => is(trx));
  }

  /**
   * Kullanıcının görebildiği şablonlar: kurumsal olanlar + kendi kişisel şablonları.
   * Pasife alınmışlar gizlenir (süresi dolunca temizlik işi siler).
   */
  async list(tenantId: string, userId: string): Promise<TemplateRow[]> {
    const { rows } = await sql<TemplateRow>`
      SELECT t.id::text AS id, t.name, t.kind, t.channel::text AS channel, t.body,
             t.corporate, t.is_default, t.created_by::text AS created_by,
             t.wa_template_name, t.wa_lang, t.wa_approval, t.subject,
             t.updated_at, u.name AS updated_by_name
        FROM dist.message_templates t
        LEFT JOIN iam.users u ON u.id = t.updated_by
       WHERE t.tenant_id = ${tenantId}::bigint
         AND t.status = 'active'
         AND (t.corporate OR t.created_by = ${userId}::bigint)
       ORDER BY t.kind, t.channel, lower(t.name)
    `.execute(this.db);

    return rows;
  }

  async byId(tenantId: string, id: string): Promise<TemplateRow | null> {
    if (!/^\d+$/.test(id)) return null;
    const { rows } = await sql<TemplateRow>`
      SELECT t.id::text AS id, t.name, t.kind, t.channel::text AS channel, t.body,
             t.corporate, t.is_default, t.created_by::text AS created_by,
             t.wa_template_name, t.wa_lang, t.wa_approval, t.subject,
             t.updated_at, u.name AS updated_by_name
        FROM dist.message_templates t
        LEFT JOIN iam.users u ON u.id = t.updated_by
       WHERE t.tenant_id = ${tenantId}::bigint AND t.id = ${id}::bigint
         AND t.status = 'active'
    `.execute(this.db);

    return rows[0] ?? null;
  }

  async insert(
    trx: Kysely<DB>,
    tenantId: string,
    veri: {
      name: string;
      kind: string;
      channel: string;
      body: string;
      corporate: boolean;
      waTemplateName: string | null;
      waLang: string;
      waApproval: string | null;
      subject: string | null;
      userId: string;
    },
  ): Promise<string> {
    const { rows } = await sql<{ id: string }>`
      INSERT INTO dist.message_templates
        (tenant_id, channel, kind, name, body, corporate, wa_template_name, wa_lang, wa_approval,
         subject, created_by, updated_by, updated_at)
      VALUES (${tenantId}::bigint, ${veri.channel}::dist.channel, ${veri.kind}, ${veri.name},
              ${veri.body}, ${veri.corporate}, ${veri.waTemplateName}, ${veri.waLang}, ${veri.waApproval},
              ${veri.subject}, ${veri.userId}::bigint, ${veri.userId}::bigint, now())
      RETURNING id::text AS id
    `.execute(trx);

    return rows[0]!.id;
  }

  async update(
    trx: Kysely<DB>,
    id: string,
    veri: {
      name: string; kind: string; channel: string; body: string; corporate: boolean;
      waTemplateName: string | null; waLang: string; waApproval: string | null; subject: string | null;
      userId: string;
    },
  ): Promise<void> {
    await sql`
      UPDATE dist.message_templates
         SET name = ${veri.name}, kind = ${veri.kind}, channel = ${veri.channel}::dist.channel,
             body = ${veri.body}, corporate = ${veri.corporate},
             wa_template_name = ${veri.waTemplateName}, wa_lang = ${veri.waLang}, wa_approval = ${veri.waApproval},
             subject = ${veri.subject}, updated_by = ${veri.userId}::bigint, updated_at = now()
       WHERE id = ${id}::bigint
    `.execute(trx);
  }

  /** Meta'dan yeniden sorulan onay durumu (5.10c "Yenile"). */
  async setWaApproval(trx: Kysely<DB>, id: string, onay: string): Promise<void> {
    await sql`
      UPDATE dist.message_templates SET wa_approval = ${onay} WHERE id = ${id}::bigint
    `.execute(trx);
  }

  /**
   * Varsayılanı taşır: kanal + tür başına tek varsayılan olduğu için önce eskisi
   * düşürülür, sonra yenisi işaretlenir (kısmi tekil indeks aksini kabul etmez).
   */
  async setDefault(
    trx: Kysely<DB>,
    tenantId: string,
    id: string,
    channel: string,
    kind: string,
  ): Promise<void> {
    await sql`
      UPDATE dist.message_templates SET is_default = false, updated_at = now()
       WHERE tenant_id = ${tenantId}::bigint AND channel = ${channel}::dist.channel
         AND kind = ${kind} AND is_default
    `.execute(trx);

    await sql`
      UPDATE dist.message_templates SET is_default = true, updated_at = now()
       WHERE id = ${id}::bigint
    `.execute(trx);
  }

  /** Varsayılanlığı kaldırır: kayıt durur, yalnız işaret düşer. */
  async clearDefault(trx: Kysely<DB>, id: string): Promise<void> {
    await sql`
      UPDATE dist.message_templates SET is_default = false, updated_at = now()
       WHERE id = ${id}::bigint
    `.execute(trx);
  }

  /**
   * Şablon kullanıldı mı: gönderimde seçili ya da gönderilmiş bir mesaja bağlı.
   * Kullanılmışsa SİLİNMEZ, pasife alınır — yoksa gönderim geçmişi hangi metnin
   * gittiğini kaybeder.
   */
  async used(tenantId: string, id: string): Promise<boolean> {
    const { rows } = await sql<{ var: boolean }>`
      SELECT EXISTS (
        SELECT 1 FROM dist.waves w
         WHERE w.tenant_id = ${tenantId}::bigint
           AND (w.invite_template_id = ${id}::bigint OR w.reminder_template_id = ${id}::bigint)
      ) OR EXISTS (
        SELECT 1 FROM dist.messages m WHERE m.template_id = ${id}::bigint
      ) AS "var"
    `.execute(this.db);

    return rows[0]?.var ?? false;
  }

  async deactivate(trx: Kysely<DB>, id: string): Promise<void> {
    await sql`
      UPDATE dist.message_templates
         SET status = 'passive', deactivated_at = now(), updated_at = now()
       WHERE id = ${id}::bigint
    `.execute(trx);
  }

  async remove(trx: Kysely<DB>, id: string): Promise<void> {
    await sql`DELETE FROM dist.message_templates WHERE id = ${id}::bigint`.execute(trx);
  }
}
