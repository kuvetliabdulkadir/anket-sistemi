// Aksiyonların SQL'i (act.actions, act.followers, act.updates). Faz 6 / 6.2.
//
// GÖRME KURALI (plan K3, G4) tek yerde: `gorunur()`. Liste ve detay aynı koşulu kullanır:
//   birimi kapsamda olan  VEYA  birimsiz ve kapsam sınırsız  VEYA  sorumlusu / takipçisi ben.
// Gecikmiş saklanmaz: son tarih < bugün (İstanbul) ve tamamlanmamış / iptal edilmemiş.
import { AKSIYON_AYARI } from '../../../common/security/feature-flags.js';
import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type RawBuilder } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import type { DB } from '../../../db/types.generated.js';
import type { Scope } from '../../auth/lib/scope.js';
import { kapsamSql } from '../../auth/lib/scope-sql.js';
import { raporErisimSql } from '../../reports/lib/report-access.js';
import type { AksiyonDurumu } from '../lib/action-rules.js';

const GECIKMIS = sql`(a.due_on < (now() AT TIME ZONE 'Europe/Istanbul')::date
                      AND a.state NOT IN ('done', 'cancelled'))`;

export interface AksiyonSatiri {
  id: string;
  title: string;
  state: AksiyonDurumu;
  priority: 'low' | 'medium' | 'high';
  due_on: string | null;
  overdue: boolean;
  owner_id: string;
  owner_name: string;
  unit_id: string | null;
  unit_name: string | null;
  survey_id: string | null;
  survey_title: string | null;
  updated_at: Date;
}

export interface AksiyonDetayi extends AksiyonSatiri {
  description: string | null;
  wave_id: string | null;
  wave_name: string | null;
  question_lineage_id: string | null;
  question_text: string | null;
  source_invitation_id: string | null;
  contact_consent: 'yes' | 'no' | null;
  follow_up_wave_id: string | null;
  follow_up_wave_name: string | null;
  /** takip gönderimi bitti mi: sonuç puanı o zaman sabitlenir (G6) */
  follow_up_done: boolean;
  baseline: Record<string, unknown> | null;
  outcome: Record<string, unknown> | null;
  cancel_reason: string | null;
  /** düzenleme yetkisi için: birimin yolu (kapsam denetimi) */
  unit_path: string | null;
  created_by_name: string;
  created_at: Date;
  done_at: Date | null;
}

export interface TekilCevapHam {
  response_id: string;
  first_name: string;
  last_name: string;
  phone_enc: Buffer | null;
  email_enc: Buffer | null;
  submitted_at: string;
  has_follow_up: boolean;
}

export interface TekilCevapSatiri {
  question_text: string;
  row_label: string | null;
  type: string;
  reverse: boolean;
  points: number | null;
  value_num: number | null;
  comment_text: string | null;
  /** Yorumun şifreli asıl hâli (K9: yalnız iletişim = evet iken çözülür) */
  comment_ct?: Buffer | null;
}

export interface ListeSuzgeci {
  states?: AksiyonDurumu[];
  overdue?: boolean;
  ownerId?: string;
  unitPath?: string;
  surveyId?: string;
  q?: string;
  limit: number;
  offset: number;
}

export interface YeniAksiyon {
  tenantId: string;
  userId: string;
  title: string;
  description: string | null;
  ownerId: string;
  unitId: string | null;
  surveyId: string | null;
  waveId: string | null;
  questionLineageId: string | null;
  priority: string;
  dueOn: string | null;
  followUpWaveId: string | null;
  baseline: Record<string, unknown> | null;
}

/** Düzenlenebilir alanlar (PUT). */
export type AksiyonAlanlari = Pick<
  YeniAksiyon,
  | 'title'
  | 'description'
  | 'ownerId'
  | 'unitId'
  | 'priority'
  | 'dueOn'
  | 'followUpWaveId'
>;

@Injectable()
export class ActionsRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  transaction<T>(is: (trx: Kysely<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => is(trx));
  }

  /** K3: bu kullanıcı bu aksiyonu görür mü (a = act.actions, u = birimi). */
  private gorunur(userId: string, scope: Scope): RawBuilder<unknown> {
    return sql`(
      (a.unit_id IS NOT NULL AND ${kapsamSql(scope, 'u.path')})
      OR (a.unit_id IS NULL AND ${scope.allUnits})
      OR a.owner_id = ${userId}::bigint
      OR EXISTS (SELECT 1 FROM act.followers f WHERE f.action_id = a.id AND f.user_id = ${userId}::bigint)
    )`;
  }

  async list(
    tenantId: string,
    userId: string,
    scope: Scope,
    f: ListeSuzgeci,
  ): Promise<{ rows: AksiyonSatiri[]; total: number }> {
    const kosullar: RawBuilder<unknown>[] = [
      sql`a.tenant_id = ${tenantId}::bigint`,
      this.gorunur(userId, scope),
    ];
    if (f.states?.length)
      kosullar.push(sql`a.state::text = ANY(${f.states}::text[])`);
    if (f.overdue) kosullar.push(GECIKMIS);
    if (f.ownerId) kosullar.push(sql`a.owner_id = ${f.ownerId}::bigint`);
    if (f.unitPath) kosullar.push(sql`u.path <@ ${f.unitPath}::ltree`);
    if (f.surveyId) kosullar.push(sql`a.survey_id = ${f.surveyId}::bigint`);
    if (f.q)
      kosullar.push(
        sql`a.title ILIKE ${'%' + f.q.replace(/[\\%_]/g, '\\$&') + '%'}`,
      );

    const { rows } = await sql<AksiyonSatiri & { toplam: number }>`
      SELECT a.id::text AS id, a.title, a.state::text AS state, a.priority::text AS priority,
             a.due_on::text AS due_on, ${GECIKMIS} AS overdue,
             a.owner_id::text AS owner_id, ou.name AS owner_name,
             a.unit_id::text AS unit_id, u.name AS unit_name,
             a.survey_id::text AS survey_id, s.title AS survey_title, a.updated_at,
             count(*) OVER ()::int AS toplam
        FROM act.actions a
        JOIN iam.users ou ON ou.id = a.owner_id
        LEFT JOIN org.units u ON u.id = a.unit_id
        LEFT JOIN survey.surveys s ON s.id = a.survey_id
       WHERE ${sql.join(kosullar, sql` AND `)}
       ORDER BY ${GECIKMIS} DESC,
                (a.state IN ('done', 'cancelled')) ASC,
                a.due_on ASC NULLS LAST, a.id DESC
       LIMIT ${f.limit} OFFSET ${f.offset}
    `.execute(this.db);
    return {
      rows: rows.map(({ toplam: _t, ...r }) => r),
      total: rows[0]?.toplam ?? 0,
    };
  }

  /** Görünürse detay; görünmüyorsa (ya da yoksa) null — varlığı da sızdırılmaz. */
  async detail(
    tenantId: string,
    id: string,
    userId: string,
    scope: Scope,
  ): Promise<AksiyonDetayi | null> {
    if (!/^\d{1,18}$/.test(id)) return null;
    const { rows } = await sql<AksiyonDetayi>`
      SELECT a.id::text AS id, a.title, a.state::text AS state, a.priority::text AS priority,
             a.due_on::text AS due_on, ${GECIKMIS} AS overdue,
             a.owner_id::text AS owner_id, ou.name AS owner_name,
             a.unit_id::text AS unit_id, u.name AS unit_name,
             a.survey_id::text AS survey_id, s.title AS survey_title, a.updated_at,
             a.description, a.wave_id::text AS wave_id, w.name AS wave_name,
             a.question_lineage_id::text AS question_lineage_id,
             (SELECT q.text FROM survey.questions q WHERE q.lineage_id = a.question_lineage_id ORDER BY q.id DESC LIMIT 1) AS question_text,
             a.source_invitation_id::text AS source_invitation_id,
             a.contact_consent,
             a.follow_up_wave_id::text AS follow_up_wave_id, fw.name AS follow_up_wave_name,
             coalesce(fw.state IN ('completed', 'stopped'), false) AS follow_up_done,
             a.baseline, a.outcome, a.cancel_reason, u.path::text AS unit_path,
             cu.name AS created_by_name, a.created_at, a.done_at
        FROM act.actions a
        JOIN iam.users ou ON ou.id = a.owner_id
        JOIN iam.users cu ON cu.id = a.created_by
        LEFT JOIN org.units u ON u.id = a.unit_id
        LEFT JOIN survey.surveys s ON s.id = a.survey_id
        LEFT JOIN dist.waves w ON w.id = a.wave_id
        LEFT JOIN dist.waves fw ON fw.id = a.follow_up_wave_id
       WHERE a.tenant_id = ${tenantId}::bigint AND a.id = ${id}::bigint
         AND ${this.gorunur(userId, scope)}
    `.execute(this.db);
    return rows[0] ?? null;
  }

  /** Paylaşım linki için aksiyon detayı (yetki doğrulaması share_links üzerinden yapılır). */
  async detailById(actionId: string): Promise<(AksiyonDetayi & { tenant_id: string }) | null> {
    if (!/^\d{1,18}$/.test(actionId)) return null;
    const { rows } = await sql<AksiyonDetayi & { tenant_id: string }>`
      SELECT a.tenant_id::text AS tenant_id,
             a.id::text AS id, a.title, a.state::text AS state, a.priority::text AS priority,
             a.due_on::text AS due_on, ${GECIKMIS} AS overdue,
             a.owner_id::text AS owner_id, ou.name AS owner_name,
             a.unit_id::text AS unit_id, u.name AS unit_name,
             a.survey_id::text AS survey_id, s.title AS survey_title, a.updated_at,
             a.description, a.wave_id::text AS wave_id, w.name AS wave_name,
             a.question_lineage_id::text AS question_lineage_id,
             (SELECT q.text FROM survey.questions q WHERE q.lineage_id = a.question_lineage_id ORDER BY q.id DESC LIMIT 1) AS question_text,
             a.source_invitation_id::text AS source_invitation_id,
             a.contact_consent,
             a.follow_up_wave_id::text AS follow_up_wave_id, fw.name AS follow_up_wave_name,
             coalesce(fw.state IN ('completed', 'stopped'), false) AS follow_up_done,
             a.baseline, a.outcome, a.cancel_reason, u.path::text AS unit_path,
             cu.name AS created_by_name, a.created_at, a.done_at
        FROM act.actions a
        JOIN iam.users ou ON ou.id = a.owner_id
        JOIN iam.users cu ON cu.id = a.created_by
        LEFT JOIN org.units u ON u.id = a.unit_id
        LEFT JOIN survey.surveys s ON s.id = a.survey_id
        LEFT JOIN dist.waves w ON w.id = a.wave_id
        LEFT JOIN dist.waves fw ON fw.id = a.follow_up_wave_id
       WHERE a.id = ${actionId}::bigint
    `.execute(this.db);
    return rows[0] ?? null;
  }

  /** Tekil (isimli) davetten gelen cevap ve kişi bilgisi. */
  async tekilCevap(invitationId: string): Promise<{ kisi: TekilCevapHam; satirlar: TekilCevapSatiri[] } | null> {
    const { rows } = await sql<TekilCevapHam>`
      SELECT r.id::text AS response_id, p.first_name, p.last_name, p.phone_enc, p.email_enc,
             to_char(COALESCE(r.submitted_at, r.submitted_on::timestamptz) AT TIME ZONE 'UTC',
                     'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS submitted_at,
             EXISTS (SELECT 1 FROM dist.follow_ups f WHERE f.response_id = r.id) AS has_follow_up
        FROM dist.invitations inv
        JOIN resp.responses r ON r.wave_id = inv.wave_id AND r.person_id = inv.person_id AND r.privacy_mode = 'named'
        JOIN people.persons p ON p.id = inv.person_id
       WHERE inv.id = ${invitationId}::bigint
       ORDER BY r.submitted_at DESC NULLS LAST LIMIT 1
    `.execute(this.db);
    const kisi = rows[0];
    if (!kisi) return null;
    const { rows: satirlar } = await sql<TekilCevapSatiri>`
      SELECT q.text AS question_text, m.label AS row_label, q.type::text AS type, q.reverse,
             CASE WHEN jsonb_typeof(q.settings->'points') = 'number'
                  THEN (q.settings->>'points')::numeric::int END AS points,
             a.value_num::float AS value_num,
             c.text_masked AS comment_text, c.text_ct AS comment_ct
        FROM resp.answers a
        JOIN survey.questions q ON q.id = a.question_id
        LEFT JOIN survey.sections sec ON sec.id = q.section_id
        LEFT JOIN survey.matrix_rows m ON m.id = a.row_id
        LEFT JOIN resp.comments c ON c.id = a.comment_id
       WHERE a.response_id = ${kisi.response_id}::uuid
         AND (a.value_num IS NOT NULL OR (c.text_masked IS NOT NULL AND btrim(c.text_masked) <> ''))
       ORDER BY COALESCE(sec.sort, 0), q.sort, COALESCE(m.sort, 0), a.id
    `.execute(this.db);
    return { kisi, satirlar };
  }

  /** Kişi bu anketin raporuna kapıdan girebilir mi (rapor erişim modu + liste; kapsam ayrıca uygulanır) */
  async raporuGorur(surveyId: string, userId: string): Promise<boolean> {
    const { rows } = await sql<{ x: boolean }>`SELECT ${raporErisimSql({ userId, sistem: false }, sql`${surveyId}::bigint`)} AS x`.execute(this.db);
    return rows[0]?.x === true;
  }

  /** Anketin sahibi mi (raporda tüm birimleri görür) */
  async anketSahibi(surveyId: string, userId: string): Promise<boolean> {
    const { rows } = await sql<{ x: boolean }>`
      SELECT EXISTS (SELECT 1 FROM survey.surveys WHERE id = ${surveyId}::bigint AND owner_id = ${userId}::bigint) AS x
    `.execute(this.db);
    return rows[0]?.x === true;
  }

  async followers(actionId: string): Promise<{ id: string; name: string }[]> {
    const { rows } = await sql<{ id: string; name: string }>`
      SELECT u.id::text AS id, u.name FROM act.followers f
        JOIN iam.users u ON u.id = f.user_id
       WHERE f.action_id = ${actionId}::bigint ORDER BY u.name
    `.execute(this.db);
    return rows;
  }

  async updates(actionId: string): Promise<
    {
      id: string;
      author_name: string;
      note: string | null;
      changes: Record<string, [unknown, unknown]> | null;
      created_at: Date;
    }[]
  > {
    const { rows } = await sql<{
      id: string;
      author_name: string;
      note: string | null;
      changes: Record<string, [unknown, unknown]> | null;
      created_at: Date;
    }>`
      SELECT d.id::text AS id, u.name AS author_name, d.note, d.changes, d.created_at
        FROM act.updates d JOIN iam.users u ON u.id = d.author_id
       WHERE d.action_id = ${actionId}::bigint
       ORDER BY d.created_at DESC, d.id DESC
    `.execute(this.db);
    return rows;
  }

  async insert(trx: Kysely<DB>, v: YeniAksiyon): Promise<string> {
    const { rows } = await sql<{ id: string }>`
      INSERT INTO act.actions (tenant_id, title, description, owner_id, unit_id, survey_id, wave_id,
                               question_lineage_id, priority, due_on, follow_up_wave_id, baseline, created_by)
      VALUES (${v.tenantId}::bigint, ${v.title}, ${v.description}, ${v.ownerId}::bigint,
              ${v.unitId}::bigint, ${v.surveyId}::bigint, ${v.waveId}::bigint,
              ${v.questionLineageId}::uuid, ${v.priority}::act.priority, ${v.dueOn}::date,
              ${v.followUpWaveId}::bigint, ${v.baseline ? JSON.stringify(v.baseline) : null}::jsonb,
              ${v.userId}::bigint)
      RETURNING id::text AS id
    `.execute(trx);
    return rows[0]!.id;
  }

  async update(trx: Kysely<DB>, id: string, v: AksiyonAlanlari): Promise<void> {
    await sql`
      UPDATE act.actions
         SET title = ${v.title}, description = ${v.description}, owner_id = ${v.ownerId}::bigint,
             unit_id = ${v.unitId}::bigint, priority = ${v.priority}::act.priority,
             due_on = ${v.dueOn}::date, follow_up_wave_id = ${v.followUpWaveId}::bigint,
             -- sorumlu ya da son tarih değişince gecikme postası yeniden gidebilsin
             overdue_notified_on = NULL, updated_at = now()
       WHERE id = ${id}::bigint
    `.execute(trx);
  }

  async setState(
    trx: Kysely<DB>,
    id: string,
    durum: AksiyonDurumu,
    iptalSebebi: string | null,
  ): Promise<void> {
    await sql`
      UPDATE act.actions
         SET state = ${durum}::act.action_state,
             done_at = CASE WHEN ${durum} = 'done' THEN now() ELSE NULL END,
             cancel_reason = ${iptalSebebi}, updated_at = now()
       WHERE id = ${id}::bigint
    `.execute(trx);
  }

  async touch(trx: Kysely<DB>, id: string): Promise<void> {
    await sql`UPDATE act.actions SET updated_at = now() WHERE id = ${id}::bigint`.execute(
      trx,
    );
  }

  async addUpdate(
    trx: Kysely<DB>,
    actionId: string,
    authorId: string,
    note: string | null,
    changes: Record<string, [unknown, unknown]> | null,
  ): Promise<void> {
    await sql`
      INSERT INTO act.updates (action_id, author_id, note, changes)
      VALUES (${actionId}::bigint, ${authorId}::bigint, ${note},
              ${changes ? JSON.stringify(changes) : null}::jsonb)
    `.execute(trx);
  }

  async setFollowers(
    trx: Kysely<DB>,
    actionId: string,
    userIds: readonly string[],
  ): Promise<void> {
    await sql`DELETE FROM act.followers WHERE action_id = ${actionId}::bigint`.execute(
      trx,
    );
    if (!userIds.length) return;
    await sql`
      INSERT INTO act.followers (action_id, user_id)
      SELECT ${actionId}::bigint, x FROM unnest(${[...userIds]}::bigint[]) x
      ON CONFLICT DO NOTHING
    `.execute(trx);
  }

  /** Sonuç puanını sabitler (yalnız boşsa: iki okuyucu yarışsa da ilk yazılan kalır). */
  async setOutcome(
    id: string,
    outcome: Record<string, unknown>,
  ): Promise<void> {
    await sql`
      UPDATE act.actions SET outcome = ${JSON.stringify(outcome)}::jsonb
       WHERE id = ${id}::bigint AND outcome IS NULL
    `.execute(this.db);
  }

  /** Posta alıcısı: etkin kullanıcının adı, e-postası, kurum adı (Ayarlar'daki şirket adı). */
  async postaAlicisi(userId: string): Promise<{
    tenantId: string;
    name: string;
    email: string | null;
    kurum: string;
  } | null> {
    const { rows } = await sql<{
      tenantId: string;
      name: string;
      email: string | null;
      kurum: string;
    }>`
      SELECT u.tenant_id::text AS "tenantId", u.name, u.email,
             coalesce(nullif(s.value #>> '{}', ''), t.name) AS kurum
        FROM iam.users u
        JOIN sys.tenants t ON t.id = u.tenant_id
        LEFT JOIN sys.settings s ON s.tenant_id = u.tenant_id AND s.key = 'general.company_name'
       WHERE u.id = ${userId}::bigint AND u.status = 'active' AND u.purged_at IS NULL
    `.execute(this.db);
    return rows[0] ?? null;
  }

  /**
   * Bugün postası gitmemiş gecikmiş işleri ALIR: günü önce yazar (SKIP LOCKED; iki zamanlayıcı
   * aynı işi iki kez almaz). `bugun` YYYY-MM-DD (İstanbul). `kiraci` yalnız testlerde.
   */
  async gecikmeTalebi(
    bugun: string,
    kiraci: string | null,
  ): Promise<
    { id: string; title: string; due_on: string; owner_id: string }[]
  > {
    const { rows } = await sql<{
      id: string;
      title: string;
      due_on: string;
      owner_id: string;
    }>`
      WITH sec AS (
        SELECT a.id FROM act.actions a
          JOIN iam.users u ON u.id = a.owner_id
         WHERE a.due_on < ${bugun}::date AND a.state NOT IN ('done', 'cancelled')
           AND (a.overdue_notified_on IS NULL OR a.overdue_notified_on < ${bugun}::date)
           AND u.status = 'active'
           AND (${kiraci}::bigint IS NULL OR a.tenant_id = ${kiraci}::bigint)
           -- Ayarlar → Genel'de aksiyonlar kapalıysa gecikme postası ve zil yok
           AND NOT EXISTS (SELECT 1 FROM sys.settings st WHERE st.tenant_id = a.tenant_id
                            AND st.key = ${AKSIYON_AYARI} AND st.value = 'false'::jsonb)
         ORDER BY a.owner_id, a.due_on
         LIMIT 500
           FOR UPDATE OF a SKIP LOCKED)
      UPDATE act.actions a SET overdue_notified_on = ${bugun}::date
        FROM sec WHERE a.id = sec.id
      RETURNING a.id::text AS id, a.title, a.due_on::text AS due_on, a.owner_id::text AS owner_id
    `.execute(this.db);
    return rows.sort((x, y) => x.due_on.localeCompare(y.due_on));
  }

  /**
   * Son güne 2 gün kala hatırlatılacak işler (057): son tarih yarın ya da öbür gün, açık, bu son
   * tarih için henüz hatırlatılmamış. Bugün açılan iş atlanır (atama postası zaten gitti).
   * Tarih önce yazılır: iki zamanlayıcı aynı postayı iki kez atmaz.
   */
  async hatirlatmaTalebi(
    bugun: string,
    kiraci: string | null,
  ): Promise<
    { id: string; title: string; due_on: string; owner_id: string }[]
  > {
    const { rows } = await sql<{
      id: string;
      title: string;
      due_on: string;
      owner_id: string;
    }>`
      WITH sec AS (
        SELECT a.id FROM act.actions a
          JOIN iam.users u ON u.id = a.owner_id
         WHERE a.due_on > ${bugun}::date AND a.due_on <= ${bugun}::date + 2
           AND a.state NOT IN ('done', 'cancelled')
           AND a.due_reminded_for IS DISTINCT FROM a.due_on
           AND (a.created_at AT TIME ZONE 'Europe/Istanbul')::date < ${bugun}::date
           AND u.status = 'active'
           AND (${kiraci}::bigint IS NULL OR a.tenant_id = ${kiraci}::bigint)
           AND NOT EXISTS (SELECT 1 FROM sys.settings st WHERE st.tenant_id = a.tenant_id
                            AND st.key = ${AKSIYON_AYARI} AND st.value = 'false'::jsonb)
         ORDER BY a.owner_id, a.due_on
         LIMIT 500
           FOR UPDATE OF a SKIP LOCKED)
      UPDATE act.actions a SET due_reminded_for = a.due_on
        FROM sec WHERE a.id = sec.id
      RETURNING a.id::text AS id, a.title, a.due_on::text AS due_on, a.owner_id::text AS owner_id
    `.execute(this.db);
    return rows.sort((x, y) => x.due_on.localeCompare(y.due_on));
  }

  /**
   * Posta gidemediyse (SMTP kesintisi) işaret geri alınır: sonraki turda yeniden denenir.
   * Yalnız bu tur yazdığı işaret silinir (son tarih arada değiştiyse dokunulmaz).
   */
  async hatirlatmaGeriAl(isler: { id: string; due_on: string }[]): Promise<void> {
    if (!isler.length) return;
    await sql`
      UPDATE act.actions a SET due_reminded_for = NULL
        FROM unnest(${isler.map((x) => x.id)}::bigint[], ${isler.map((x) => x.due_on)}::date[]) AS g(id, due)
       WHERE a.id = g.id AND a.due_reminded_for = g.due
    `.execute(this.db);
  }

  async isFollower(actionId: string, userId: string): Promise<boolean> {
    const { rows } = await sql`
      SELECT 1 FROM act.followers WHERE action_id = ${actionId}::bigint AND user_id = ${userId}::bigint
    `.execute(this.db);
    return rows.length > 0;
  }

  // --- Doğrulama için okumalar ---

  async user(
    tenantId: string,
    id: string,
  ): Promise<{
    id: string;
    name: string;
    is_super_admin: boolean;
    active: boolean;
  } | null> {
    if (!/^\d{1,18}$/.test(id)) return null;
    const { rows } = await sql<{
      id: string;
      name: string;
      is_super_admin: boolean;
      active: boolean;
    }>`
      SELECT id::text AS id, name, is_super_admin, (status = 'active' AND purged_at IS NULL) AS active
        FROM iam.users WHERE tenant_id = ${tenantId}::bigint AND id = ${id}::bigint
    `.execute(this.db);
    return rows[0] ?? null;
  }

  /** Atanabilir aday listesi için kurumun etkin kullanıcıları. */
  async activeUsers(
    tenantId: string,
  ): Promise<{ id: string; name: string; is_super_admin: boolean }[]> {
    const { rows } = await sql<{
      id: string;
      name: string;
      is_super_admin: boolean;
    }>`
      SELECT id::text AS id, name, is_super_admin FROM iam.users
       WHERE tenant_id = ${tenantId}::bigint AND status = 'active' AND purged_at IS NULL
       ORDER BY name LIMIT 1000
    `.execute(this.db);
    return rows;
  }

  async unit(
    tenantId: string,
    id: string,
  ): Promise<{ id: string; path: string; name: string } | null> {
    if (!/^\d{1,18}$/.test(id)) return null;
    const { rows } = await sql<{ id: string; path: string; name: string }>`
      SELECT id::text AS id, path::text AS path, name FROM org.units
       WHERE tenant_id = ${tenantId}::bigint AND id = ${id}::bigint AND status = 'active'
    `.execute(this.db);
    return rows[0] ?? null;
  }

  async surveyExists(tenantId: string, id: string): Promise<boolean> {
    if (!/^\d{1,18}$/.test(id)) return false;
    const { rows } = await sql`
      SELECT 1 FROM survey.surveys
       WHERE tenant_id = ${tenantId}::bigint AND id = ${id}::bigint AND deleted_at IS NULL
    `.execute(this.db);
    return rows.length > 0;
  }

  /** Gönderim bu ankete mi ait (taslak hariç). */
  async waveOfSurvey(surveyId: string, waveId: string): Promise<boolean> {
    if (!/^\d{1,18}$/.test(waveId)) return false;
    const { rows } = await sql`
      SELECT 1 FROM dist.waves
       WHERE id = ${waveId}::bigint AND survey_id = ${surveyId}::bigint AND state <> 'draft'
    `.execute(this.db);
    return rows.length > 0;
  }

  /** Soru kökü bu anketin bir sürümünde var mı. */
  async questionOfSurvey(
    surveyId: string,
    lineageId: string,
  ): Promise<boolean> {
    if (!/^[0-9a-f-]{36}$/i.test(lineageId)) return false;
    const { rows } = await sql`
      SELECT 1 FROM survey.questions q JOIN survey.versions v ON v.id = q.version_id
       WHERE v.survey_id = ${surveyId}::bigint AND q.lineage_id = ${lineageId}::uuid LIMIT 1
    `.execute(this.db);
    return rows.length > 0;
  }
}
