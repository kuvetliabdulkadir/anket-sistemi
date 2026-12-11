// Aksiyon paylaşım linkleri SQL'i (act.share_links, göç 077).
import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';

export interface PaylasimSatiri {
  id: string;
  tenant_id: string;
  action_id: string;
  owner_id: string;
  claimed_device_hash: Buffer | null;
  otp_hash: Buffer | null;
  otp_expires_at: Date | null;
  otp_attempts: number;
  otp_sent_at: Date | null;
  expires_at: Date;
}

@Injectable()
export class ActionShareRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async olustur(v: {
    tenantId: string;
    actionId: string;
    ownerId: string;
    tokenHash: Buffer;
    expiresAt: Date;
  }): Promise<void> {
    await sql`
      INSERT INTO act.share_links (tenant_id, action_id, owner_id, token_hash, expires_at)
      VALUES (${v.tenantId}::bigint, ${v.actionId}::bigint, ${v.ownerId}::bigint, ${v.tokenHash}, ${v.expiresAt})
    `.execute(this.db);
  }

  async bul(tokenHash: Buffer): Promise<PaylasimSatiri | null> {
    const { rows } = await sql<PaylasimSatiri>`
      SELECT id::text AS id, tenant_id::text AS tenant_id, action_id::text AS action_id,
             owner_id::text AS owner_id, claimed_device_hash, otp_hash, otp_expires_at,
             otp_attempts, otp_sent_at, expires_at
        FROM act.share_links
       WHERE token_hash = ${tokenHash} AND expires_at > now()
       LIMIT 1
    `.execute(this.db);
    return rows[0] ?? null;
  }

  /** İlk tıklamada cihaza kilitler (yalnız henüz kilitlenmemişse). */
  async cihazBagla(id: string, deviceHash: Buffer): Promise<boolean> {
    const { rows } = await sql<{ id: string }>`
      UPDATE act.share_links
         SET claimed_device_hash = ${deviceHash}
       WHERE id = ${id}::bigint AND claimed_device_hash IS NULL
       RETURNING id::text AS id
    `.execute(this.db);
    return rows.length > 0;
  }

  async otpKaydet(id: string, otpHash: Buffer, otpExpiresAt: Date): Promise<void> {
    await sql`
      UPDATE act.share_links
         SET otp_hash = ${otpHash}, otp_expires_at = ${otpExpiresAt}, otp_attempts = 0, otp_sent_at = now()
       WHERE id = ${id}::bigint
    `.execute(this.db);
  }

  async otpDenemeArtir(id: string): Promise<void> {
    await sql`
      UPDATE act.share_links SET otp_attempts = otp_attempts + 1 WHERE id = ${id}::bigint
    `.execute(this.db);
  }

  /** Kodu atomik olarak tüketip cihazı yetkilendirir; eşleşmezse / süresi dolduysa / kilitliyse false döner. */
  async otpTemizleVeBagla(
    id: string,
    otpHash: Buffer,
    maxAttempts: number,
    deviceHash: Buffer,
  ): Promise<boolean> {
    const { rows } = await sql<{ id: string }>`
      UPDATE act.share_links
         SET claimed_device_hash = ${deviceHash},
             otp_hash = NULL,
             otp_expires_at = NULL,
             otp_attempts = 0
       WHERE id = ${id}::bigint
         AND otp_hash = ${otpHash}
         AND otp_expires_at > now()
         AND otp_attempts < ${maxAttempts}
       RETURNING id::text AS id
    `.execute(this.db);
    return rows.length > 0;
  }
}
