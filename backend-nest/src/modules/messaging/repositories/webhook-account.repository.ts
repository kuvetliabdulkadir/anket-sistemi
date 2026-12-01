// WhatsApp webhook'unun hesap tarafı SQL'i (göç 058): Meta uygulama anahtarı, doğrulama kodu,
// son bildirim anı. Yalnız kiracının varsayılan, etkin Meta hesabı (channel_accounts).
import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';

export interface WebhookSatiri {
  id: string;
  tenant_id: string;
  settings: Record<string, unknown>;
  webhook_secret_enc: Buffer | null;
  webhook_secret_last4: string | null;
  webhook_verify_token: string | null;
  last_webhook_at: Date | null;
}

const SECIM = sql`
  SELECT id::text AS id, tenant_id::text AS tenant_id, settings, webhook_secret_enc,
         webhook_secret_last4, webhook_verify_token, last_webhook_at
    FROM dist.channel_accounts
   WHERE channel = 'whatsapp' AND provider = 'meta' AND is_default AND status = 'active'`;

@Injectable()
export class WebhookAccountRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async kiracininki(tenantId: string): Promise<WebhookSatiri | null> {
    const { rows } = await sql<WebhookSatiri>`${SECIM} AND tenant_id = ${tenantId}::bigint`.execute(this.db);
    return rows[0] ?? null;
  }

  /** Meta'nın bildirimdeki numara kimliğiyle hesap (kiracı buradan bulunur). */
  async numaradan(phoneNumberId: string): Promise<WebhookSatiri | null> {
    const { rows } = await sql<WebhookSatiri>`
      ${SECIM} AND settings->>'phoneNumberId' = ${phoneNumberId} LIMIT 1`.execute(this.db);
    return rows[0] ?? null;
  }

  /** Meta adresi eklerken gönderdiği doğrulama kodu bir hesabınkiyle aynı mı. */
  async kodVarMi(kod: string): Promise<boolean> {
    const { rows } = await sql`${SECIM} AND webhook_verify_token = ${kod} LIMIT 1`.execute(this.db);
    return rows.length > 0;
  }

  /** Kod yoksa yazar; varsa dokunmaz (Meta'ya girilmiş kod değişmesin). */
  async koduKur(id: string, kod: string): Promise<void> {
    await sql`
      UPDATE dist.channel_accounts SET webhook_verify_token = ${kod}
       WHERE id = ${id}::bigint AND webhook_verify_token IS NULL
    `.execute(this.db);
  }

  async anahtarYaz(id: string, enc: Buffer, last4: string | null, userId: string): Promise<void> {
    await sql`
      UPDATE dist.channel_accounts
         SET webhook_secret_enc = ${enc}, webhook_secret_last4 = ${last4 ?? ''},
             updated_by = ${userId}::bigint, updated_at = now()
       WHERE id = ${id}::bigint
    `.execute(this.db);
  }

  async bildirimGeldi(id: string): Promise<void> {
    await sql`UPDATE dist.channel_accounts SET last_webhook_at = now() WHERE id = ${id}::bigint`.execute(
      this.db,
    );
  }
}
