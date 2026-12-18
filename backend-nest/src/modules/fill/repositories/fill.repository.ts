import { ApiError } from '../../../common/http/api-error.js';
// Doldurma uçlarının SQL'i (Faz 3 / 3.9). Panel oturumu YOK: kimlik linkteki token + cihaz çerezi.
// Token ve çerez yalnız sha256 özetleriyle aranır.
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import { dosyaSinirlari, lockPhotoPolicy, photoLimitBytes, photoUsedBytes } from '../../settings/photo-policy.js';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import { runAsSystem } from '../../../db/tenant-context.js';
import type { DB } from '../../../db/types.generated.js';
import type { OturumSatiri } from '../lib/link-decision.js';
import type { TetikKaydi } from '../../automations/services/action-trigger.service.js';

/** Davet + gönderim + anket: link çözümünde gereken her şey. */
export interface DavetSatiri {
  invitation_id: string;
  token_ver: number;
  progress_state: string;
  opened_at: Date | null;
  wave_id: string;
  survey_id: string;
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
  tenant_id: string;
  person_id: string;
  unit_id_snap: string;
  unit_path_snap: string;
  person_type_snap: string;
  started_at: Date | null;
  /** otomatik gönderimde kural ve takip ayarı (Faz 4 / 4.11); elle gönderimde null */
  rule_id: string | null;
  follow_cfg: unknown;
  /** Ayarlar → Doldurma ekranı: logo konumu (left / center / hidden); kaydedilmemişse null */
  logo_position: string | null;
  /** Ayarlar → Genel: destek iletişimi (Yardım penceresi); kaydedilmemişse null */
  support_contact: string | null;
}

const DAVET_SELECT = sql`
  SELECT i.id::text AS invitation_id, i.token_ver, i.progress_state::text AS progress_state, i.opened_at,
         w.id::text AS wave_id, w.survey_id::text AS survey_id, w.state::text AS wave_state, w.privacy_mode::text AS privacy_mode, w.min_group,
         w.opens_at, w.closes_at, w.takeover_policy, w.single_device,
         s.title AS survey_title, v.definition, v.id::text AS version_id, p.phone_last4,
         w.tenant_id::text AS tenant_id, i.person_id::text AS person_id, i.unit_id_snap::text AS unit_id_snap,
         i.unit_path_snap::text AS unit_path_snap, i.person_type_snap, i.started_at,
         ar.id::text AS rule_id, ar.config->'followUp' AS follow_cfg,
         (SELECT st.value #>> '{}' FROM sys.settings st
           WHERE st.tenant_id = w.tenant_id AND st.key = 'fill.logo_position') AS logo_position,
         (SELECT st.value #>> '{}' FROM sys.settings st
           WHERE st.tenant_id = w.tenant_id AND st.key = 'general.support_contact') AS support_contact
    FROM dist.invitations i
    JOIN dist.waves w ON w.id = i.wave_id
    LEFT JOIN dist.automation_rules ar ON ar.id = w.automation_rule_id
    JOIN survey.surveys s ON s.id = w.survey_id
    LEFT JOIN survey.versions v ON v.id = w.version_id
    JOIN people.persons p ON p.id = i.person_id`;

@Injectable()
export class FillRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  transaction<T>(is: (trx: Kysely<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => is(trx));
  }

  /** Linkin oturumu ve daveti. Kurum henüz bilinmediği için sistem kapsamında aranır;
   *  çağıran ardından bindLinkTenant ile kapsamı davetin kurumuna daraltır. */
  linkBul(hash: Buffer) {
    return runAsSystem(async () => {
      const harcanmis = await this.sessionByToken(hash);
      const davet = harcanmis
        ? await this.byInvitation(harcanmis.invitationId)
        : await this.byFreshToken(hash);
      return { harcanmis, davet };
    });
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

  /**
   * Taslak yazılır; ilk kayıtta davet "başladı" olur (anonimde de tutulur, gösterilmez — K5).
   * Önce davet satırı güncellenir (gönderimle aynı kilit sırası: davet → taslak); böylece eş zamanlı
   * gönderimle kilitlenme (500) olmaz. Davet bu arada tamamlandıysa geç gelen taslak yazılmaz.
   */
  async saveDraft(v: {
    invitationId: string;
    versionId: string;
    ct: Buffer;
    answered: number;
    expiresAt: Date;
  }): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      const { rows } = await sql<{ id: string }>`
        UPDATE dist.invitations
           SET started_at = coalesce(started_at, now()),
               progress_state = CASE WHEN progress_state IN ('none', 'opened')
                                     THEN 'started'::dist.progress_state ELSE progress_state END
         WHERE id = ${v.invitationId}::bigint AND progress_state <> 'completed'
        RETURNING id::text AS id
      `.execute(trx);
      if (!rows[0]) return;
      await sql`
        INSERT INTO resp.drafts (invitation_id, version_id, answers_ct, answered_ct, expires_at)
        VALUES (${v.invitationId}::bigint, ${v.versionId}::bigint, ${v.ct}, ${v.answered}, ${v.expiresAt})
        ON CONFLICT (invitation_id) DO UPDATE
           SET version_id = EXCLUDED.version_id, answers_ct = EXCLUDED.answers_ct,
               answered_ct = EXCLUDED.answered_ct, rev = resp.drafts.rev + 1,
               updated_at = now(), expires_at = EXCLUDED.expires_at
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

  /* ---------- gönder (3.9d) ---------- */

  async pendingThumb(invitation: string, question: string, id: string) {
    const { rows } = await sql<{thumb: Buffer}>`
      SELECT thumb FROM resp.photos WHERE invitation_id = ${invitation} AND question_id = ${question}
      AND id = ${id}::uuid AND expires_at > now() AND octet_length(thumb) > 0
    `.execute(this.db);
    return rows[0]?.thumb;
  }

  /** Bekleyen belgenin adı ve boyutu (taslak yeniden açılınca listede göstermek için). */
  async pendingDocument(invitation: string, question: string, id: string) {
    const { rows } = await sql<{ name: string; mime: string; size: number }>`
      SELECT name, mime, octet_length(image)::int AS size FROM resp.photos
      WHERE invitation_id = ${invitation} AND question_id = ${question} AND id = ${id}::uuid
        AND kind = 'document' AND expires_at > now() AND octet_length(image) > 0
    `.execute(this.db);
    return rows[0];
  }

  /** Bekleyen belgenin içeriği (doldurma ekranında görüntülemek için). */
  async pendingDocumentFile(invitation: string, question: string, id: string) {
    const { rows } = await sql<{ name: string; mime: string; data: Buffer }>`
      SELECT name, mime, image AS data FROM resp.photos
      WHERE invitation_id = ${invitation} AND question_id = ${question} AND id = ${id}::uuid
        AND kind = 'document' AND expires_at > now() AND octet_length(image) > 0
    `.execute(this.db);
    return rows[0];
  }

  /** Sorunun kabul ettiği türler (questions.settings.accept; yoksa yalnız fotoğraf). */
  async questionAccept(question: string): Promise<unknown> {
    const { rows } = await sql<{ accept: unknown }>`
      SELECT settings->'accept' AS accept FROM survey.questions WHERE id = ${question}
    `.execute(this.db);
    return rows[0]?.accept;
  }

  /** Davetin hâlâ duran (süresi dolmamış, silinmemiş) bekleyen fotoğrafları */
  async livePhotoIds(invitation: string): Promise<Set<string>> {
    const { rows } = await sql<{id: string}>`
      SELECT id::text AS id FROM resp.photos
      WHERE invitation_id = ${invitation} AND expires_at > now() AND octet_length(image) > 0
    `.execute(this.db);
    return new Set(rows.map((r) => r.id));
  }

  async discardPhoto(invitation: string, question: string, id: string) {
    // İçeriği hemen sil. Boş satır süre dolana kadar yükleme limitine dahil kalır.
    await sql`
      UPDATE resp.photos SET image = ''::bytea, thumb = ''::bytea
      WHERE invitation_id = ${invitation} AND question_id = ${question}
        AND id = ${id}::uuid AND expires_at > now()
    `.execute(this.db);
  }

  /** Fotoğraf ya da belge (kind = 'document': name + mime dolu, thumb boş). */
  async savePhoto(tenant: string, invitation: string, question: string,
    photo: {image: Buffer; thumb: Buffer; kind?: 'photo' | 'document'; name?: string; mime?: string}) {
    const limitBytes = photoLimitBytes();
    return this.db.transaction().execute(async trx => {
      // Aynı soruda aynı fotoğraf varsa yeni satır açılmaz; var olanın kimliği döner.
      // Yenilemede cevaptan düşen fotoğraf böylece yeniden bağlanabilir.
      const {rows: same} = await sql<{id:string}>`
        SELECT id FROM resp.photos
        WHERE invitation_id = ${invitation} AND question_id = ${question}
          AND expires_at > now() AND octet_length(image) > 0 AND image = ${photo.image}
        LIMIT 1
      `.execute(trx);
      if (same[0]) return {id: same[0].id, duplicate: true};
      if (limitBytes !== null) {
        await lockPhotoPolicy(trx, tenant);
        const usedBytes = await photoUsedBytes(trx, tenant);
        if (usedBytes + photo.image.length + photo.thumb.length > limitBytes) {
          throw new ApiError(507, 'PHOTO_QUOTA_EXCEEDED');
        }
      }
      await sql`SELECT id FROM dist.invitations WHERE id = ${invitation} FOR UPDATE`.execute(trx);
      const {rows} = await sql<{id:string}>`
        INSERT INTO resp.photos(invitation_id,question_id,image,thumb,kind,name,mime)
        SELECT ${invitation}, ${question}, ${photo.image}, ${photo.thumb},
          ${photo.kind ?? 'photo'}, ${photo.name ?? null}, ${photo.mime ?? null}
        FROM resp.photos WHERE invitation_id = ${invitation} AND expires_at > now()
        HAVING count(*) < 40 AND count(*) FILTER (WHERE expires_at > now()+interval '1439 minutes') < 10
        RETURNING id
      `.execute(trx);
      if (!rows[0]) throw new ApiError(429, 'PHOTO_UPLOAD_LIMIT');
      return {id: rows[0].id, duplicate: false};
    });
  }

  async questionMap(versionId: string): Promise<
    {
      id: string;
      client_id: string;
      type: string;
      text: string;
      reverse: boolean;
      options: { value: string; id: string }[];
      rows: { key: string; id: string }[];
    }[]
  > {
    const { rows } = await sql<{
      id: string;
      client_id: string;
      type: string;
      text: string;
      reverse: boolean;
      options: { value: string; id: string }[];
      rows: { key: string; id: string }[];
    }>`
      SELECT q.id::text AS id, q.settings->>'id' AS client_id, q.type::text AS type,
             q.text, q.reverse,
             coalesce((SELECT json_agg(json_build_object('value', o.value, 'id', o.id::text))
                         FROM survey.question_options o WHERE o.question_id = q.id), '[]') AS options,
             coalesce((SELECT json_agg(json_build_object('key', r.row_key, 'id', r.id::text))
                         FROM survey.matrix_rows r WHERE r.question_id = q.id), '[]') AS rows
        FROM survey.questions q WHERE q.version_id = ${versionId}::bigint
    `.execute(this.db);
    return rows;
  }

  /** Maskeleme sözlüğünün ham hali: kurumun kişilerinin adları, soyadları, sicilleri. */
  async maskWords(
    tenantId: string,
  ): Promise<
    { first_name: string; last_name: string; external_ref: string | null }[]
  > {
    const { rows } = await sql<{
      first_name: string;
      last_name: string;
      external_ref: string | null;
    }>`
      SELECT first_name, last_name, external_ref FROM people.persons
       WHERE tenant_id = ${tenantId}::bigint AND purged_at IS NULL
    `.execute(this.db);
    return rows;
  }

  /** Bu gönderim anahtarı daha önce başarıyla kullanıldı mı? */
  async submitKeyUsed(tenantId: string, key: string): Promise<boolean> {
    const { rows } = await sql`
      SELECT 1 FROM sys.idempotency_keys WHERE tenant_id = ${tenantId}::bigint AND key = ${key}
    `.execute(this.db);
    return rows.length > 0;
  }

  /**
   * Cevabı tek işlemde yazar. Davet kilitlenir; bu arada doldurulmuşsa false (ikinci gönderim).
   * Yanıt satırı + cevaplar + yorumlar; davet "doldurdu", kilit ve taslak temizlenir.
   */
  async submit(v: {
    d: DavetSatiri;
    idemKey: string | null;
    durationBucket: string | null;
    satirlar: {
      questionId: string;
      photos?: string[];
      optionId?: string;
      rowId?: string;
      valueNum?: number;
      valueDate?: string;
      yorum?: { ct: Buffer; masked: string; entities: unknown };
    }[];
    /** "İletişime geçelim mi?" sorusuna Evet: aynı işlemde takip satırı (Faz 4 / 4.11) */
    takip?: { ruleId: string; low: boolean } | null;
    /** Aksiyon tetikleyicisi yeniden deneme bağlamı (göç 071); isimli gönderimde dolu */
    tetik?: TetikKaydi | null;
  }): Promise<boolean> {
    return this.db.transaction().execute(async (trx) => {
      const kilit = await sql<{ progress_state: string }>`
        SELECT progress_state::text AS progress_state FROM dist.invitations
         WHERE id = ${v.d.invitation_id}::bigint FOR UPDATE
      `.execute(trx);
      if (kilit.rows[0]?.progress_state === 'completed') return false;

      const isimli = v.d.privacy_mode === 'named';
      const { rows } = await sql<{ id: string }>`
        INSERT INTO resp.responses (tenant_id, wave_id, version_id, privacy_mode, person_id, unit_id, unit_path,
                                    person_type, submitted_on, submitted_at, duration_bucket, release_no,
                                    dealer_unit_id)
        VALUES (${v.d.tenant_id}::bigint, ${v.d.wave_id}::bigint, ${v.d.version_id}::bigint,
                ${v.d.privacy_mode}::survey.privacy_mode, ${v.d.person_id}::bigint, ${v.d.unit_id_snap}::bigint,
                ${v.d.unit_path_snap}::ltree, ${v.d.person_type_snap}, (now() AT TIME ZONE 'Europe/Istanbul')::date,
                ${isimli ? sql`now()` : sql`NULL`}, ${v.durationBucket},
                -- isimli cevap raporda hemen sayılır; anonim, parti dağıtımını bekler (göç 043, K2)
                ${isimli ? sql`0` : sql`NULL`},
                -- bayi kırılımı (K11): cevap anındaki birimi kapsayan en yakın bayi birimi
                (SELECT d.id FROM org.units d JOIN org.unit_types dt ON dt.id = d.type_id
                  WHERE dt.is_dealer AND d.tenant_id = ${v.d.tenant_id}::bigint
                    AND ${v.d.unit_path_snap}::ltree <@ d.path
                  ORDER BY nlevel(d.path) DESC LIMIT 1))
        RETURNING id::text AS id
      `.execute(trx);
      const cevapId = rows[0]!.id;

      for (const s of v.satirlar) {
        if (s.photos) {
          const bound = await sql`
            UPDATE resp.photos SET response_id = ${cevapId}::uuid, invitation_id = NULL, expires_at = NULL
            WHERE invitation_id = ${v.d.invitation_id} AND question_id = ${s.questionId}
              AND expires_at > now() AND octet_length(image) > 0 AND id = ANY(${s.photos}::uuid[])
            RETURNING id, kind
          `.execute(trx);
          if (bound.rows.length !== s.photos.length) throw new BadRequestException();
          // Tür başına sınır (fotoğraf: maxItems, belge: maxDocs); sorunun ayarından
          const ayar = await sql<{ ayarlar: Record<string, unknown> }>`
            SELECT settings AS ayarlar FROM survey.questions WHERE id = ${s.questionId}
          `.execute(trx);
          const sinir = dosyaSinirlari(ayar.rows[0]?.ayarlar ?? {});
          const say = (tur: string) => (bound.rows as { kind: string }[]).filter((r) => r.kind === tur).length;
          if (say('photo') > sinir.photo || say('document') > sinir.document) throw new BadRequestException();
          await sql`INSERT INTO resp.answers(response_id, question_id, photo_count)
            VALUES (${cevapId}, ${s.questionId}, ${s.photos.length})`.execute(trx);
          continue;
        }
        let yorumId: string | null = null;
        if (s.yorum) {
          const y = await sql<{ id: string }>`
            INSERT INTO resp.comments (response_id, question_id, text_ct, text_masked, masked_entities)
            VALUES (${cevapId}::uuid, ${s.questionId}::bigint, ${s.yorum.ct}, ${s.yorum.masked},
                    ${JSON.stringify(s.yorum.entities)}::jsonb)
            RETURNING id::text AS id
          `.execute(trx);
          yorumId = y.rows[0]!.id;
        }
        await sql`
          INSERT INTO resp.answers (response_id, question_id, row_id, option_id, value_num, value_date, comment_id)
          VALUES (${cevapId}::uuid, ${s.questionId}::bigint, ${s.rowId ?? null}::bigint, ${s.optionId ?? null}::bigint,
                  ${s.valueNum ?? null}, ${s.valueDate ?? null}::date, ${yorumId}::bigint)
        `.execute(trx);
      }

      if (v.takip) {
        await sql`
          INSERT INTO dist.follow_ups (tenant_id, rule_id, response_id, low)
          VALUES (${v.d.tenant_id}::bigint, ${v.takip.ruleId}::bigint, ${cevapId}::uuid, ${v.takip.low})
        `.execute(trx);
      }

      if (v.tetik) {
        await sql`
          INSERT INTO act.trigger_retries (invitation_id, tenant_id, context)
          VALUES (${v.d.invitation_id}::bigint, ${v.d.tenant_id}::bigint, ${JSON.stringify(v.tetik)}::jsonb)
          ON CONFLICT (invitation_id) DO NOTHING
        `.execute(trx);
      }

      await sql`
        UPDATE dist.invitations
           SET progress_state = 'completed', lease_holder = NULL, lease_until = NULL,
               started_at = coalesce(started_at, now())
         WHERE id = ${v.d.invitation_id}::bigint
      `.execute(trx);
      await sql`DELETE FROM resp.drafts WHERE invitation_id = ${v.d.invitation_id}::bigint`.execute(
        trx,
      );
      // Yüklenip cevaba girmeyen fotoğraflar beklemeden silinir (bağlananların invitation_id'si boş)
      await sql`DELETE FROM resp.photos WHERE invitation_id = ${v.d.invitation_id}::bigint`.execute(trx);
      if (v.idemKey) {
        await sql`
          INSERT INTO sys.idempotency_keys (tenant_id, key, request_hash, response)
          VALUES (${v.d.tenant_id}::bigint, ${v.idemKey}, ${Buffer.alloc(1)}, '{}'::jsonb)
          ON CONFLICT DO NOTHING
        `.execute(trx);
      }
      return true;
    });
  }
}
