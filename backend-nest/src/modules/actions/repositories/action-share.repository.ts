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

  /** Ayrılan süreyi sonraki güncellemelerde aynı gönderimi tanımak için kullanır. */
  async otpGonderiminiAyir(id: string, beklemeMs: number): Promise<Date | 'cooldown' | 'pending'> {
    const { rows: [ayrilan] } = await sql<{ otp_send_pending_until: Date }>`
      UPDATE act.share_links
         SET otp_send_pending_until = date_trunc('milliseconds', clock_timestamp()) + interval '2 minutes'
       WHERE id = ${id}::bigint AND expires_at > now()
         AND (otp_send_pending_until IS NULL OR otp_send_pending_until <= now())
         AND (otp_sent_at IS NULL OR otp_sent_at <= now() - ${beklemeMs}::int * interval '1 millisecond')
       RETURNING otp_send_pending_until
    `.execute(this.db);
    if (ayrilan) return ayrilan.otp_send_pending_until;

    const { rows: [durum] } = await sql<{ cooldown: boolean | null }>`
      SELECT otp_sent_at > now() - ${beklemeMs}::int * interval '1 millisecond' AS cooldown
        FROM act.share_links WHERE id = ${id}::bigint AND expires_at > now()
    `.execute(this.db);
    return durum?.cooldown ? 'cooldown' : 'pending';
  }

  async otpGonderiminiTamamla(id: string, ayrilan: Date, otpHash: Buffer, omurDk: number): Promise<boolean> {
    const { rows } = await sql<{ id: string }>`
      UPDATE act.share_links
         SET otp_hash = ${otpHash}, otp_expires_at = now() + ${omurDk}::int * interval '1 minute',
             otp_attempts = 0, otp_sent_at = now(), otp_send_pending_until = NULL
       WHERE id = ${id}::bigint AND otp_send_pending_until = ${ayrilan}
       RETURNING id::text AS id
    `.execute(this.db);
    return rows.length > 0;
  }

  async otpGonderiminiBirak(id: string, ayrilan: Date): Promise<void> {
    await sql`
      UPDATE act.share_links SET otp_send_pending_until = NULL
       WHERE id = ${id}::bigint AND otp_send_pending_until = ${ayrilan}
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
