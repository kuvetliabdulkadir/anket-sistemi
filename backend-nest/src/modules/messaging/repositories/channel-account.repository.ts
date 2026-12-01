// Kanal hesaplarının SQL'i (Faz 5 / 5.1, göç 045). Kiracı başına kanal başına tek varsayılan hesap.
// Gizli değer burada yalnız şifreli bayt olarak geçer; açma / şifreleme servisin işi.
import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';

export type Kanal = 'sms' | 'whatsapp' | 'email';

export interface HesapSatiri {
  id: string;
  provider: string;
  settings: Record<string, unknown>;
  credentials_enc: Buffer;
  secret_last4: string | null;
  last_success_at: Date | null;
  last_error_code: string | null;
  balance: number | null;
  balance_at: Date | null;
  updated_at: Date;
  /** webhook (058): uygulama anahtarı girilmiş mi + Meta'dan son bildirim */
  webhook_secret_last4: string | null;
  last_webhook_at: Date | null;
}

@Injectable()
export class ChannelAccountRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async bul(tenantId: string, kanal: Kanal): Promise<HesapSatiri | null> {
    const { rows } = await sql<HesapSatiri>`
      SELECT id::text AS id, provider, settings, credentials_enc, secret_last4,
             last_success_at, last_error_code, balance, balance_at, updated_at,
             webhook_secret_last4, last_webhook_at
        FROM dist.channel_accounts
       WHERE tenant_id = ${tenantId}::bigint AND channel = ${kanal}::dist.channel
         AND is_default AND status = 'active'
    `.execute(this.db);
    return rows[0] ?? null;
  }

  /**
   * Varsayılan hesabı yazar (yoksa ekler). `sifreli` null ise mevcut gizli değer korunur.
   * Sağlayıcı ya da gizli değer değişince eski durum ve bakiye silinir (başka hesaba aitler).
   */
  async yaz(v: {
    tenantId: string;
    kanal: Kanal;
    provider: string;
    settings: Record<string, unknown>;
    sifreli: { enc: Buffer; last4: string | null } | null;
    userId: string;
  }): Promise<void> {
    const ayar = JSON.stringify(v.settings);
    await this.db.transaction().execute(async (trx) => {
      const { rows } = await sql<{ id: string; provider: string }>`
        SELECT id::text AS id, provider FROM dist.channel_accounts
         WHERE tenant_id = ${v.tenantId}::bigint AND channel = ${v.kanal}::dist.channel
           AND is_default AND status = 'active'
         FOR UPDATE
      `.execute(trx);
      const mevcut = rows[0];
      if (!mevcut) {
        if (!v.sifreli) throw new Error('Yeni hesapta gizli değer zorunlu');
        await sql`
          INSERT INTO dist.channel_accounts
                 (tenant_id, channel, provider, credentials_enc, secret_last4, is_default, settings, updated_by)
          VALUES (${v.tenantId}::bigint, ${v.kanal}::dist.channel, ${v.provider}, ${v.sifreli.enc},
                  ${v.sifreli.last4}, true, ${ayar}::jsonb, ${v.userId}::bigint)
        `.execute(trx);
        return;
      }
      const sifirla = mevcut.provider !== v.provider || v.sifreli !== null;
      await sql`
        UPDATE dist.channel_accounts
           SET provider = ${v.provider}, settings = ${ayar}::jsonb,
               credentials_enc = COALESCE(${v.sifreli?.enc ?? null}::bytea, credentials_enc),
               secret_last4 = CASE WHEN ${v.sifreli !== null} THEN ${v.sifreli?.last4 ?? null} ELSE secret_last4 END,
               last_success_at = CASE WHEN ${sifirla} THEN NULL ELSE last_success_at END,
               last_error_code = CASE WHEN ${sifirla} THEN NULL ELSE last_error_code END,
               balance = CASE WHEN ${sifirla} THEN NULL ELSE balance END,
               balance_at = CASE WHEN ${sifirla} THEN NULL ELSE balance_at END,
               updated_by = ${v.userId}::bigint, updated_at = now()
         WHERE id = ${mevcut.id}::bigint
      `.execute(trx);
    });
  }

  /** Son bağlantı denemesinin sonucu (gönderim, test, bakiye sorgusu). */
  async durum(id: string, hata: string | null): Promise<void> {
    await sql`
      UPDATE dist.channel_accounts
         SET last_success_at = CASE WHEN ${hata}::text IS NULL THEN now() ELSE last_success_at END,
             last_error_code = ${hata}
       WHERE id = ${id}::bigint
    `.execute(this.db);
  }

  async bakiye(id: string, adet: number): Promise<void> {
    await sql`
      UPDATE dist.channel_accounts SET balance = ${adet}, balance_at = now() WHERE id = ${id}::bigint
    `.execute(this.db);
  }
}
