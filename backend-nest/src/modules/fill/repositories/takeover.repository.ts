// Devralma (başka cihaza geçiş) SQL'i (Faz 3 / 3.10a, plan K16).
// Kod sayımı dist.messages'taki kind='otp' satırlarından (yalnız gerçekten gidenler sayılır).
import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';

@Injectable()
export class TakeoverRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** Bu davete şimdiye kadar giden kodların zamanları. */
  async sentCodes(invitationId: string): Promise<Date[]> {
    const { rows } = await sql<{ t: Date }>`
      SELECT created_at AS t FROM dist.messages
       WHERE invitation_id = ${invitationId}::bigint AND kind = 'otp' AND state <> 'failed'
    `.execute(this.db);
    return rows.map((r) => r.t);
  }

  /** Kişinin şifreli telefonu ve kör indeksi. */
  async phoneOf(
    invitationId: string,
  ): Promise<{ phone_enc: Buffer | null; phone_bidx: Buffer | null }> {
    const { rows } = await sql<{
      phone_enc: Buffer | null;
      phone_bidx: Buffer | null;
    }>`
      SELECT p.phone_enc, p.phone_bidx FROM dist.invitations i JOIN people.persons p ON p.id = i.person_id
       WHERE i.id = ${invitationId}::bigint
    `.execute(this.db);
    return rows[0] ?? { phone_enc: null, phone_bidx: null };
  }

  /** Yeni kod: öncekinin yerine geçer, deneme sayacı sıfırlanır. */
  async saveCode(
    invitationId: string,
    ozet: Buffer,
    expiresAt: Date,
  ): Promise<void> {
    await sql`
      INSERT INTO dist.takeover_codes (invitation_id, code_hash, expires_at, attempts)
      VALUES (${invitationId}::bigint, ${ozet}, ${expiresAt}, 0)
      ON CONFLICT (invitation_id) DO UPDATE
         SET code_hash = EXCLUDED.code_hash, expires_at = EXCLUDED.expires_at, attempts = 0,
             created_at = now()
    `.execute(this.db);
  }

  /** Kod gönderiminin kaydı (metin saklanmaz; sayım ve maliyet için). */
  async logOtp(v: {
    invitationId: string;
    toBidx: Buffer;
    idemKey: string;
    sonuc: { providerMsgId: string; segments: number } | { hata: string };
  }): Promise<void> {
    const ok = 'providerMsgId' in v.sonuc;
    await sql`
      INSERT INTO dist.messages (invitation_id, kind, channel, to_bidx, idem_key, state, provider_msg_id,
                                 segments, error_reason, attempts, sent_at)
      VALUES (${v.invitationId}::bigint, 'otp', 'sms', ${v.toBidx}, ${v.idemKey},
              ${ok ? 'sent' : 'failed'}::dist.delivery_state,
              ${ok ? (v.sonuc as { providerMsgId: string }).providerMsgId : null},
              ${ok ? (v.sonuc as { segments: number }).segments : null},
              ${ok ? null : (v.sonuc as { hata: string }).hata}, 1, ${ok ? new Date() : null})
    `.execute(this.db);
  }

  async getCode(
    invitationId: string,
  ): Promise<{
    code_hash: Buffer | null;
    expires_at: Date | null;
    attempts: number;
  } | null> {
    const { rows } = await sql<{
      code_hash: Buffer | null;
      expires_at: Date | null;
      attempts: number;
    }>`
      SELECT code_hash, expires_at, attempts FROM dist.takeover_codes WHERE invitation_id = ${invitationId}::bigint
    `.execute(this.db);
    return rows[0] ?? null;
  }

  /**
   * Deneme hakkı ayırır: karşılaştırmadan ÖNCE sayaç tek UPDATE ile artar. Aynı anda gelen
   * istekler satır kilidinde sıraya girer; hak bitince satır dönmez (karşılaştırma yapılmaz).
   * Önceden sayaç yanlış denemeden SONRA artıyordu: eşzamanlı istekler 5 hakkı aşabiliyordu.
   */
  async reserveAttempt(
    invitationId: string,
    hak: number,
  ): Promise<{ code_hash: Buffer; attempts: number } | null> {
    const { rows } = await sql<{ code_hash: Buffer; attempts: number }>`
      UPDATE dist.takeover_codes SET attempts = attempts + 1
       WHERE invitation_id = ${invitationId}::bigint AND code_hash IS NOT NULL
         AND expires_at > now() AND attempts < ${hak}
       RETURNING code_hash, attempts
    `.execute(this.db);
    return rows[0] ?? null;
  }

  /** Yanlış deneme sonrası: hak bittiyse kod ölür. Kalan hakkı döner. */
  async wrongAttempt(
    invitationId: string,
    attempts: number,
    hak: number,
  ): Promise<number> {
    if (attempts >= hak) {
      await sql`
        UPDATE dist.takeover_codes SET code_hash = NULL, expires_at = NULL
         WHERE invitation_id = ${invitationId}::bigint AND attempts >= ${hak}
      `.execute(this.db);
    }
    return Math.max(0, hak - attempts);
  }

  /**
   * Doğru kod: bu cihaz davetin TEK etkin oturumu olur, kilit ona geçer, kod silinir.
   *   - link harcanmışsa: o linkin oturum satırı bu cihazın çerezine devredilir;
   *   - link tazeyse (hatırlatma): link harcanır ve bu cihaza yeni oturum açılır.
   * Diğer bütün oturumlar (eski cihaz) iptal edilir. Döner: yeni oturumun kimliği (= leaseId).
   */
  async takeover(v: {
    invitationId: string;
    spentSessionId: string | null;
    fresh: { ver: number; spentHash: Buffer; nextHash: Buffer } | null;
    secretHash: Buffer;
  }): Promise<string> {
    return this.db.transaction().execute(async (trx) => {
      let oturum: string;
      if (v.spentSessionId) {
        await sql`
          UPDATE dist.fill_sessions SET secret_hash = ${v.secretHash}, via = 'takeover', revoked_at = NULL,
                 last_seen_at = now()
           WHERE id = ${v.spentSessionId}::uuid
        `.execute(trx);
        oturum = v.spentSessionId;
      } else {
        await sql`
          UPDATE dist.invitations SET token_ver = token_ver + 1, token_hash = ${v.fresh!.nextHash}
           WHERE id = ${v.invitationId}::bigint AND token_ver = ${v.fresh!.ver}
        `.execute(trx);
        const { rows } = await sql<{ id: string }>`
          INSERT INTO dist.fill_sessions (invitation_id, token_hash, secret_hash, via)
          VALUES (${v.invitationId}::bigint, ${v.fresh!.spentHash}, ${v.secretHash}, 'takeover')
          RETURNING id::text AS id
        `.execute(trx);
        oturum = rows[0]!.id;
      }
      await sql`
        UPDATE dist.fill_sessions SET revoked_at = now()
         WHERE invitation_id = ${v.invitationId}::bigint AND id <> ${oturum}::uuid AND revoked_at IS NULL
      `.execute(trx);
      await sql`
        UPDATE dist.invitations SET lease_holder = ${oturum}::uuid, lease_epoch = lease_epoch + 1,
               lease_until = now() + interval '90 seconds'
         WHERE id = ${v.invitationId}::bigint
      `.execute(trx);
      await sql`DELETE FROM dist.takeover_codes WHERE invitation_id = ${v.invitationId}::bigint`.execute(
        trx,
      );
      return oturum;
    });
  }
}
