// WhatsApp webhook durumlarının SQL'i (30 Kasım plan, 4. adım). Durum yalnız İLERİ gider:
// gönderildi < iletildi < okundu. Geç gelen "gönderildi" ya da okunduktan sonra gelen "iletildi"
// hiçbir şeyi değiştirmez. "Gitmedi" yalnız henüz "gönderildi"deki mesaja yazılır.
// Her gerçek değişiklik dist.message_events'e bir satır (Meta'nın zamanıyla).
// Gelen "DUR": kişinin WhatsApp izni kapanır + denetim kaydı (5. adım).
import { Inject, Injectable } from '@nestjs/common';
import { sql, type RawBuilder } from 'kysely';
import { AuditService } from '../../../audit/audit.service.js';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';

// queued/failed 0 sayılır: davet başka kanaldan sonradan iletilmiş olabilir
const SIRA = (s: RawBuilder<unknown>) => sql`
  CASE ${s} WHEN 'sent' THEN 1 WHEN 'delivered' THEN 2 WHEN 'read' THEN 3 ELSE 0 END`;

@Injectable()
export class WhatsappStatusRepository {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  /**
   * İletildi / okundu. Döner: mesaj ilerlediyse true. Davetin teslim durumu da (geri düşmeden).
   * Mesaj hesabın kendi gönderdiği olmalı (hesap + Meta kimliği tekil, 007).
   */
  async ilerlet(
    hesapId: string,
    wamid: string,
    durum: 'delivered' | 'read',
    zaman: Date,
  ): Promise<boolean> {
    return this.db.transaction().execute(async (trx) => {
      const { rows } = await sql<{ id: string; invitation_id: string | null }>`
        UPDATE dist.messages m SET state = ${durum}::dist.delivery_state
         WHERE m.channel_account_id = ${hesapId}::bigint AND m.provider_msg_id = ${wamid}
           AND m.channel = 'whatsapp' AND m.state IN ('sent', 'delivered', 'read')
           AND ${SIRA(sql`m.state::text`)} < ${SIRA(sql`${durum}::text`)}
        RETURNING m.id::text AS id, m.invitation_id::text AS invitation_id
      `.execute(trx);
      const m = rows[0];
      if (!m) return false;
      await sql`
        INSERT INTO dist.message_events (message_id, state, occurred_at)
        VALUES (${m.id}::bigint, ${durum}::dist.delivery_state, ${zaman})
      `.execute(trx);
      if (m.invitation_id)
        await sql`
          UPDATE dist.invitations i SET delivery_state = ${durum}::dist.delivery_state
           WHERE i.id = ${m.invitation_id}::bigint
             AND ${SIRA(sql`i.delivery_state::text`)} < ${SIRA(sql`${durum}::text`)}
        `.execute(trx);
      return true;
    });
  }

  /**
   * Gitmedi. Döner: mesaj kimliği + bu bildirimde mi yazıldı (yeni). Mesaj zaten "gitmedi" ise
   * (tekrar bildirim) de kimlik döner: önceki işlemde başarısızlık yazılıp sıradaki kanal kuyruğa
   * alınamadan kesinti olduysa, Meta'nın tekrarında yedek yeniden denenir (yedek kaydı tekildir).
   * Mesaj başka bir durumdaysa (iletildi / okundu) null.
   */
  async basarisiz(
    hesapId: string,
    wamid: string,
    sebep: string,
    zaman: Date,
  ): Promise<{ id: string; yeni: boolean } | null> {
    return this.db.transaction().execute(async (trx) => {
      const { rows } = await sql<{ id: string; invitation_id: string | null }>`
        UPDATE dist.messages m SET state = 'failed', error_reason = ${sebep}
         WHERE m.channel_account_id = ${hesapId}::bigint AND m.provider_msg_id = ${wamid}
           AND m.channel = 'whatsapp' AND m.state = 'sent'
        RETURNING m.id::text AS id, m.invitation_id::text AS invitation_id
      `.execute(trx);
      const m = rows[0];
      if (!m) {
        const { rows: once } = await sql<{ id: string }>`
          SELECT m.id::text AS id FROM dist.messages m
           WHERE m.channel_account_id = ${hesapId}::bigint AND m.provider_msg_id = ${wamid}
             AND m.channel = 'whatsapp' AND m.state = 'failed'
        `.execute(trx);
        return once[0] ? { id: once[0].id, yeni: false } : null;
      }
      await sql`
        INSERT INTO dist.message_events (message_id, state, occurred_at)
        VALUES (${m.id}::bigint, 'failed', ${zaman})
      `.execute(trx);
      if (m.invitation_id)
        await sql`
          UPDATE dist.invitations SET delivery_state = 'failed'
           WHERE id = ${m.invitation_id}::bigint AND delivery_state = 'sent'
        `.execute(trx);
      return { id: m.id, yeni: true };
    });
  }

  /**
   * Kişi WhatsApp'tan "DUR" yazdı: izni açık kişilerin izni kapanır, her biri için denetim kaydı
   * (yapan yok: kişinin kendi tercihi; metin yazılmaz). Döner: kapanan kişi sayısı (tekrarında 0).
   * Kuyrukta bekleyen WhatsApp mesajları ayrıca silinmez: işçi gönderirken izne bakar.
   */
  async waKapat(tenantId: string, telBidx: Buffer): Promise<number> {
    return this.db.transaction().execute(async (trx) => {
      const { rows } = await sql<{ id: string }>`
        UPDATE people.persons SET wa_ok = false, updated_at = now()
         WHERE tenant_id = ${tenantId}::bigint AND phone_bidx = ${telBidx}
           AND wa_ok AND purged_at IS NULL
        RETURNING id::text AS id
      `.execute(trx);
      for (const k of rows)
        await this.audit.append(trx, {
          tenantId,
          actorId: null,
          action: 'person.waOptout',
          subjectType: 'person',
          subjectId: k.id,
          meta: { channel: 'whatsapp' },
        });
      return rows.length;
    });
  }
}
