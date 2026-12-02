// İletildi raporunun SQL'i (Faz 5 / 5.5, göç 046).
// Sorulacak mesaj "alınırken" son sorgu zamanı hemen yazılır (FOR UPDATE SKIP LOCKED): iki tur
// aynı mesajı aynı anda sormaz, sonuç gelmezse 5 dk sonra yeniden sorulur, 48 saatten sonra bırakılır.
import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import { davetDurumunuHesapla } from '../lib/invitation-state.js';

export interface RaporMesaji {
  id: string;
  provider_msg_id: string;
  invitation_id: string | null;
  account_id: string;
  tenant_id: string;
}

@Injectable()
export class DeliveryReportRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** Sorulma zamanı gelmiş en çok `adet` mesaj (alınanların zamanı hemen tazelenir). */
  async al(adet: number, kiraci: string | null): Promise<RaporMesaji[]> {
    const { rows } = await sql<RaporMesaji>`
      UPDATE dist.messages m SET report_checked_at = now()
        FROM dist.channel_accounts a
       WHERE a.id = m.channel_account_id
         AND m.id IN (
           SELECT x.id FROM dist.messages x
             JOIN dist.channel_accounts xa ON xa.id = x.channel_account_id
            WHERE x.state = 'sent' AND x.channel_account_id IS NOT NULL
              AND x.channel = 'sms' -- WhatsApp durumu Meta bildirimiyle gelir, SMS sağlayıcısına sorulmaz
              AND x.provider_msg_id IS NOT NULL AND x.provider_msg_id NOT LIKE 'dup-%'
              AND x.sent_at > now() - interval '48 hours'
              AND (x.report_checked_at IS NULL OR x.report_checked_at < now() - interval '5 minutes')
              AND (${kiraci}::bigint IS NULL OR xa.tenant_id = ${kiraci}::bigint)
            ORDER BY x.report_checked_at NULLS FIRST, x.sent_at
            LIMIT ${adet}
              FOR UPDATE OF x SKIP LOCKED)
      RETURNING m.id::text AS id, m.provider_msg_id, m.invitation_id::text AS invitation_id,
                a.id::text AS account_id, a.tenant_id::text AS tenant_id
    `.execute(this.db);
    return rows;
  }

  /** Sonucu yazar: mesaj, olay kaydı ve davetin teslim durumu. Durum gerçekten değiştiyse true. */
  async yaz(m: RaporMesaji, durum: 'delivered' | 'failed'): Promise<boolean> {
    return this.db.transaction().execute(async (trx) => {
      const { rows } = await sql<{ id: string }>`
        UPDATE dist.messages
           SET state = ${durum}::dist.delivery_state,
               error_reason = CASE WHEN ${durum} = 'failed' THEN 'undelivered' ELSE error_reason END
         WHERE id = ${m.id}::bigint AND state = 'sent'
        RETURNING id::text AS id
      `.execute(trx);
      if (!rows.length) return false;
      await sql`
        INSERT INTO dist.message_events (message_id, state, occurred_at)
        VALUES (${m.id}::bigint, ${durum}::dist.delivery_state, now())
      `.execute(trx);
      // Davet: mesajlarının en iyi sonucu (WhatsApp önce "gitmedi" dese de SMS iletildiyse iletildi)
      if (m.invitation_id) await davetDurumunuHesapla(trx, m.invitation_id);
      return true;
    });
  }
}
