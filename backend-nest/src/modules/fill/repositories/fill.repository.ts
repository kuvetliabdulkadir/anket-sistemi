// Doldurma uçlarının SQL'i (Faz 3 / 3.9). Panel oturumu YOK: kimlik linkteki token + cihaz çerezi.
// Token ve çerez yalnız sha256 özetleriyle aranır.
import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import type { DB } from '../../../db/types.generated.js';
import type { OturumSatiri } from '../lib/link-decision.js';

/** Davet + gönderim + anket: link çözümünde gereken her şey. */
export interface DavetSatiri {
  invitation_id: string;
  token_ver: number;
  progress_state: string;
  opened_at: Date | null;
  wave_id: string;
  wave_state: string;
  privacy_mode: string;
  min_group: number;
  opens_at: Date | null;
  closes_at: Date | null;
  takeover_policy: string;
  single_device: boolean;
  survey_title: string;
  definition: Record<string, unknown> | null;
  version_id: string;
  phone_last4: string | null;
}

const DAVET_SELECT = sql`
  SELECT i.id::text AS invitation_id, i.token_ver, i.progress_state::text AS progress_state, i.opened_at,
         w.id::text AS wave_id, w.state::text AS wave_state, w.privacy_mode::text AS privacy_mode, w.min_group,
         w.opens_at, w.closes_at, w.takeover_policy, w.single_device,
         s.title AS survey_title, v.definition, v.id::text AS version_id, p.phone_last4
    FROM dist.invitations i
    JOIN dist.waves w ON w.id = i.wave_id
    JOIN survey.surveys s ON s.id = w.survey_id
    LEFT JOIN survey.versions v ON v.id = w.version_id
    JOIN people.persons p ON p.id = i.person_id`;

@Injectable()
export class FillRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  transaction<T>(is: (trx: Kysely<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => is(trx));
  }

  /** Token davetin şu anki (taze) token'ı mı? */
  async byFreshToken(hash: Buffer): Promise<DavetSatiri | null> {
    const { rows } =
      await sql<DavetSatiri>`${DAVET_SELECT} WHERE i.token_hash = ${hash}`.execute(
        this.db,
      );
    return rows[0] ?? null;
  }

  async byInvitation(id: string): Promise<DavetSatiri | null> {
    const { rows } =
      await sql<DavetSatiri>`${DAVET_SELECT} WHERE i.id = ${id}::bigint`.execute(
        this.db,
      );
    return rows[0] ?? null;
  }

  /** Token harcanmış bir linkin oturumu mu? */
  async sessionByToken(
    hash: Buffer,
  ): Promise<(OturumSatiri & { invitationId: string }) | null> {
    const { rows } = await sql<{
      id: string;
      invitation_id: string;
      secret_hash: Buffer;
      revoked: boolean;
    }>`
      SELECT id::text AS id, invitation_id::text AS invitation_id, secret_hash, (revoked_at IS NOT NULL) AS revoked
        FROM dist.fill_sessions WHERE token_hash = ${hash}
    `.execute(this.db);
    const r = rows[0];
    return r
      ? {
          id: r.id,
          invitationId: r.invitation_id,
          secretHash: r.secret_hash,
          revoked: r.revoked,
        }
      : null;
  }

  async sessionsOf(invitationId: string): Promise<OturumSatiri[]> {
    const { rows } = await sql<{
      id: string;
      secret_hash: Buffer;
      revoked: boolean;
    }>`
      SELECT id::text AS id, secret_hash, (revoked_at IS NOT NULL) AS revoked
        FROM dist.fill_sessions WHERE invitation_id = ${invitationId}::bigint
    `.execute(this.db);
    return rows.map((r) => ({
      id: r.id,
      secretHash: r.secret_hash,
      revoked: r.revoked,
    }));
  }

  /**
   * Taze token'ı harcar ve bu cihaza bağlar: oturum satırı (harcanan token → çerez) yazılır, davetin
   * token'ı bir sonraki sürüme geçer (hatırlatma yeni link taşır). Sürüm değişmişse (aynı anda iki
   * açılış) false: ikinci istek kaybeder.
   */
  async bind(
    trx: Kysely<DB>,
    v: {
      invitationId: string;
      ver: number;
      spentHash: Buffer;
      nextHash: Buffer;
      secretHash: Buffer;
    },
  ): Promise<boolean> {
    const r = await sql`
      UPDATE dist.invitations SET token_ver = token_ver + 1, token_hash = ${v.nextHash}
       WHERE id = ${v.invitationId}::bigint AND token_ver = ${v.ver} AND token_hash = ${v.spentHash}
    `.execute(trx);
    if (Number(r.numAffectedRows ?? 0) !== 1) return false;
    await sql`
      INSERT INTO dist.fill_sessions (invitation_id, token_hash, secret_hash, via)
      VALUES (${v.invitationId}::bigint, ${v.spentHash}, ${v.secretHash}, 'link')
    `.execute(trx);
    return true;
  }

  async touchSession(id: string): Promise<void> {
    await sql`UPDATE dist.fill_sessions SET last_seen_at = now() WHERE id = ${id}::uuid`.execute(
      this.db,
    );
  }

  /** İlk açılış: açılma zamanı (anonimde de tutulur, kişi bazında gösterilmez — K5). */
  async markOpened(invitationId: string): Promise<void> {
    await sql`
      UPDATE dist.invitations
         SET opened_at = coalesce(opened_at, now()),
             progress_state = CASE WHEN progress_state = 'none' THEN 'opened'::dist.progress_state ELSE progress_state END
       WHERE id = ${invitationId}::bigint
    `.execute(this.db);
  }

  /* ---------- tek cihaz kilidi (3.9b) ---------- */

  /**
   * Kilidi bu cihaz oturumuna verir: boşsa, süresi dolmuşsa, zaten bu oturumdaysa ya da gönderimde
   * "tek cihaz" kapalıysa. Başka oturum tutuyorsa false. Kilit 90 sn; sayfa 30 sn'de bir yeniler.
   */
  async takeLease(
    invitationId: string,
    sessionId: string,
    zorla: boolean,
  ): Promise<boolean> {
    const r = await sql`
      UPDATE dist.invitations
         SET lease_holder = ${sessionId}::uuid, lease_epoch = lease_epoch + 1,
             lease_until = now() + interval '90 seconds'
       WHERE id = ${invitationId}::bigint
         AND (${zorla} OR lease_holder IS NULL OR lease_holder = ${sessionId}::uuid
              OR lease_until IS NULL OR lease_until < now())
    `.execute(this.db);
    return Number(r.numAffectedRows ?? 0) === 1;
  }

  /** Kilidi yeniler; kilit artık bu oturumda değilse (devralındı) false. */
  async renewLease(invitationId: string, sessionId: string): Promise<boolean> {
    const r = await sql`
      UPDATE dist.invitations SET lease_until = now() + interval '90 seconds'
       WHERE id = ${invitationId}::bigint AND lease_holder = ${sessionId}::uuid
    `.execute(this.db);
    return Number(r.numAffectedRows ?? 0) === 1;
  }

  /* ---------- yarım cevap (3.9c) ---------- */

  async draftKey(invitationId: string): Promise<Buffer | null> {
    const { rows } = await sql<{ k: Buffer | null }>`
      SELECT draft_key_enc AS k FROM dist.invitations WHERE id = ${invitationId}::bigint
    `.execute(this.db);
    return rows[0]?.k ?? null;
  }

  /** Anahtar boşsa yazar; her durumda geçerli (kazanan) anahtarı döner. */
  async setDraftKeyIfEmpty(
    invitationId: string,
    sarili: Buffer,
  ): Promise<Buffer> {
    const { rows } = await sql<{ k: Buffer }>`
      UPDATE dist.invitations SET draft_key_enc = coalesce(draft_key_enc, ${sarili})
       WHERE id = ${invitationId}::bigint RETURNING draft_key_enc AS k
    `.execute(this.db);
    return rows[0]!.k;
  }

  /** Taslak yazılır; ilk kayıtta davet "başladı" olur (anonimde de tutulur, gösterilmez — K5). */
  async saveDraft(v: {
    invitationId: string;
    versionId: string;
    ct: Buffer;
    answered: number;
    expiresAt: Date;
  }): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      await sql`
        INSERT INTO resp.drafts (invitation_id, version_id, answers_ct, answered_ct, expires_at)
        VALUES (${v.invitationId}::bigint, ${v.versionId}::bigint, ${v.ct}, ${v.answered}, ${v.expiresAt})
        ON CONFLICT (invitation_id) DO UPDATE
           SET version_id = EXCLUDED.version_id, answers_ct = EXCLUDED.answers_ct,
               answered_ct = EXCLUDED.answered_ct, rev = resp.drafts.rev + 1,
               updated_at = now(), expires_at = EXCLUDED.expires_at
      `.execute(trx);
      await sql`
        UPDATE dist.invitations
           SET started_at = coalesce(started_at, now()),
               progress_state = CASE WHEN progress_state IN ('none', 'opened')
                                     THEN 'started'::dist.progress_state ELSE progress_state END
         WHERE id = ${v.invitationId}::bigint
      `.execute(trx);
    });
  }

  async getDraft(
    invitationId: string,
  ): Promise<{ version_id: string; answers_ct: Buffer } | null> {
    const { rows } = await sql<{ version_id: string; answers_ct: Buffer }>`
      SELECT version_id::text AS version_id, answers_ct FROM resp.drafts
       WHERE invitation_id = ${invitationId}::bigint AND expires_at > now()
    `.execute(this.db);
    return rows[0] ?? null;
  }
}
