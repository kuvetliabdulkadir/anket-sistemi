// Anket ve sürüm SQL'i (survey.surveys, survey.versions). Kurallar serviste.
//
// "Açık sürüm": taslak varsa taslak, yoksa en son yayınlanan. Editör bunu açar.
import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import type { DB, SurveyQuestionType } from '../../../db/types.generated.js';
import type { SurveyDoc } from '../lib/survey-doc.js';
import type { YayinPlani } from '../lib/survey-publish.js';
import { FOTO_SORU_ANAHTARI, fotoSoruSiniri } from '../../settings/photo-policy.js';

export interface SurveyRow {
  id: string;
  title: string;
  category_id: string | null;
  state: string;
  report_access: 'standard' | 'restricted';
  version_id: string;
  no: number;
  version_state: 'draft' | 'published' | 'retired';
  draft_doc: SurveyDoc | null;
  definition: SurveyDoc | null;
  draft_rev: number;
  updated_at: Date;
}

@Injectable()
export class SurveysRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  transaction<T>(is: (trx: Kysely<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => is(trx));
  }

  /** Kişinin kendi (silinmemiş) anketi ve açık sürümü. Başkasınınki null (K2: "bulunamadı"). */
  async acik(tenantId: string, ownerId: string, id: string, db: Kysely<DB> = this.db): Promise<SurveyRow | null> {
    if (!/^\d+$/.test(id)) return null;
    const r = await sql<SurveyRow>`
      SELECT s.id::text AS id, s.title, s.category_id::text AS category_id, s.state::text AS state, s.report_access,
             v.id::text AS version_id, v.no, v.state::text AS version_state,
             v.draft_doc, v.definition, v.draft_rev, v.updated_at
        FROM survey.surveys s
        JOIN LATERAL (
          SELECT * FROM survey.versions v
           WHERE v.survey_id = s.id
           ORDER BY (v.state = 'draft') DESC, v.no DESC
           LIMIT 1
        ) v ON true
       WHERE s.tenant_id = ${tenantId} AND s.owner_id = ${ownerId} AND s.id = ${id}
         AND s.deleted_at IS NULL`.execute(db);
    return r.rows[0] ?? null;
  }

  /** Ayarlar → Doldurma ekranı'ndaki varsayılan metinler (kaydedilmemişse alan gelmez). */
  async varsayilanMetinler(tenantId: string): Promise<{ welcome?: string; thanks?: string }> {
    const { rows } = await sql<{ key: string; value: unknown }>`
      SELECT key, value FROM sys.settings
       WHERE tenant_id = ${tenantId}::bigint AND key IN ('fill.welcome', 'fill.thanks')
    `.execute(this.db);
    const al = (k: string) => {
      const v = rows.find((r) => r.key === k)?.value;
      return typeof v === 'string' && v.trim() ? v : undefined;
    };
    return { welcome: al('fill.welcome'), thanks: al('fill.thanks') };
  }

  /** Kurumun aktif kategorisi mi (anket yalnız aktif kategoriye bağlanır). */
  async aktifKategori(tenantId: string, id: string): Promise<boolean> {
    if (!/^\d+$/.test(id)) return false;
    const r = await this.db
      .selectFrom('survey.categories')
      .select('id')
      .where('tenant_id', '=', tenantId)
      .where('id', '=', id)
      .where('active', '=', true)
      .executeTakeFirst();
    return !!r;
  }

  /** Anketi ve ilk taslak sürümünü (v1) açar. */
  async olustur(
    trx: Kysely<DB>,
    v: {
      tenantId: string;
      ownerId: string;
      title: string;
      categoryId: string | null;
      doc: SurveyDoc;
      reportAccess: 'standard' | 'restricted';
    },
  ): Promise<string> {
    const s = await trx
      .insertInto('survey.surveys')
      .values({
        tenant_id: v.tenantId,
        owner_id: v.ownerId,
        title: v.title,
        category_id: v.categoryId,
        report_access: v.reportAccess,
      })
      .returning(sql<string>`id::text`.as('id'))
      .executeTakeFirstOrThrow();
    await trx
      .insertInto('survey.versions')
      .values({ survey_id: s.id, no: 1, draft_doc: JSON.stringify(v.doc) })
      .execute();
    return s.id;
  }

  /**
   * Taslağı yazar; yalnız sayaç beklenen değerdeyse (eşzamanlı iki pencere). Tek UPDATE
   * olduğu için kontrol ile yazma arasına başka istek giremez. Yazılamadıysa null.
   */
  async taslakYaz(
    trx: Kysely<DB>,
    versionId: string,
    beklenenRev: number,
    doc: SurveyDoc,
  ): Promise<{ draft_rev: number; updated_at: Date } | null> {
    const r = await sql<{ draft_rev: number; updated_at: Date }>`
      UPDATE survey.versions
         SET draft_doc = ${JSON.stringify(doc)}::jsonb, draft_rev = draft_rev + 1, updated_at = now()
       WHERE id = ${versionId} AND state = 'draft' AND draft_rev = ${beklenenRev}
       RETURNING draft_rev, updated_at`.execute(trx);
    return r.rows[0] ?? null;
  }

  async basligiYaz(trx: Kysely<DB>, id: string, title: string, categoryId: string | null): Promise<void> {
    await trx.updateTable('survey.surveys').set({ title, category_id: categoryId }).where('id', '=', id).execute();
  }

  /** Yayındaki sürümden yeni taslak sürüm açar (2.6). İçerik yayın anındaki anlık görüntü. */
  async yeniSurumAc(trx: Kysely<DB>, v: { surveyId: string; parentId: string; no: number; doc: SurveyDoc }): Promise<void> {
    await trx
      .insertInto('survey.versions')
      .values({ survey_id: v.surveyId, no: v.no, draft_doc: JSON.stringify(v.doc), parent_version_id: v.parentId })
      .execute();
  }

  /* ---------- yayınlama (2.5) ---------- */

  /** Kurumun eşik alt sınırı (Ayarlar → Genel); ayar yoksa null. */
  async esikTabani(tenantId: string): Promise<number | null> {
    const r = await sql<{ value: unknown }>`
      SELECT value FROM sys.settings WHERE tenant_id = ${tenantId} AND key = 'privacy.min_group_floor'`.execute(this.db);
    const n = Number(r.rows[0]?.value);
    return Number.isFinite(n) ? n : null;
  }

  /** Ayarlar → Genel: soru başına en çok fotoğraf (yoksa varsayılan 3). */
  async fotoSiniri(tenantId: string): Promise<number> {
    const r = await sql<{ value: unknown }>`
      SELECT value FROM sys.settings WHERE tenant_id = ${tenantId} AND key = ${FOTO_SORU_ANAHTARI}`.execute(this.db);
    return fotoSoruSiniri(r.rows[0]?.value);
  }

  /**
   * Taslak satırını kilitler ve sayacını verir. Yayın bitene kadar aynı taslağa kayıt
   * bekler; böylece okunan belge ile yayınlanan belge arasına başka kayıt giremez.
   */
  async taslagiKilitle(trx: Kysely<DB>, versionId: string): Promise<number | null> {
    const r = await sql<{ draft_rev: number }>`
      SELECT draft_rev FROM survey.versions WHERE id = ${versionId} AND state = 'draft' FOR UPDATE`.execute(trx);
    return r.rows[0]?.draft_rev ?? null;
  }

  /** Önceki yayındaki soruların soy kimlikleri: editör kimliği → lineage_id. */
  async soyHatlari(trx: Kysely<DB>, surveyId: string): Promise<Map<string, string>> {
    const r = await sql<{ cid: string; lineage_id: string }>`
      SELECT q.settings->>'id' AS cid, q.lineage_id::text AS lineage_id
        FROM survey.questions q
       WHERE q.version_id = (SELECT id FROM survey.versions
                              WHERE survey_id = ${surveyId} AND state <> 'draft'
                              ORDER BY no DESC LIMIT 1)`.execute(trx);
    return new Map(r.rows.filter((x) => x.cid).map((x) => [x.cid, x.lineage_id]));
  }

  /**
   * Planı tablolara yazar ve sürümü yayına alır. Sıra önemli: satırlar sürüm hâlâ TASLAKKEN
   * yazılır (kilit tetikleyicisi yayındaki sürüme yazmayı reddeder), en son durum değişir.
   */
  async yayinla(
    trx: Kysely<DB>,
    v: { surveyId: string; versionId: string; plan: YayinPlani; soy: Map<string, string>; doc: SurveyDoc; ozet: Buffer },
  ): Promise<void> {
    const bolumIdleri: string[] = [];
    for (const b of v.plan.bolumler) {
      const r = await trx
        .insertInto('survey.sections')
        .values({ version_id: v.versionId, title: b.title, sort: b.sort })
        .returning(sql<string>`id::text`.as('id'))
        .executeTakeFirstOrThrow();
      bolumIdleri.push(r.id);
    }

    for (const q of v.plan.sorular) {
      const soru = await trx
        .insertInto('survey.questions')
        .values({
          version_id: v.versionId,
          section_id: bolumIdleri[q.bolum]!,
          key: q.key,
          ...(v.soy.has(q.clientId) ? { lineage_id: v.soy.get(q.clientId)! } : {}),
          type: q.type as SurveyQuestionType,
          text: q.text,
          help_text: q.helpText,
          required: q.required,
          settings: JSON.stringify(q.settings),
          dimension: q.dimension,
          reverse: q.reverse,
          sort: q.sort,
        })
        .returning(sql<string>`id::text`.as('id'))
        .executeTakeFirstOrThrow();

      if (q.secenekler.length) {
        await trx
          .insertInto('survey.question_options')
          .values(q.secenekler.map((o) => ({ question_id: soru.id, value: o.value, label: o.label, sort: o.sort, is_other: o.isOther })))
          .execute();
      }
      if (q.satirlar.length) {
        await trx
          .insertInto('survey.matrix_rows')
          .values(q.satirlar.map((r) => ({ question_id: soru.id, row_key: r.rowKey, label: r.label, sort: r.sort })))
          .execute();
      }
      if (q.kosul) {
        await trx
          .insertInto('survey.logic_rules')
          .values({ version_id: v.versionId, target_question_id: soru.id, condition: JSON.stringify(q.kosul) })
          .execute();
      }
    }

    // Önceki yayın emekliye ayrılır: yeni gönderimler yeni sürümle yapılır.
    await sql`UPDATE survey.versions SET state = 'retired'
               WHERE survey_id = ${v.surveyId} AND state = 'published'`.execute(trx);
    await sql`UPDATE survey.versions
                 SET state = 'published', definition = ${JSON.stringify(v.doc)}::jsonb,
                     definition_hash = ${v.ozet}, published_at = now(), updated_at = now()
               WHERE id = ${v.versionId}`.execute(trx);
    // İlk yayında anket "Planlı" olur; gönderim (Faz 3) başlayınca "Aktif" (sahte API ile aynı).
    await sql`UPDATE survey.surveys SET state = 'scheduled'
               WHERE id = ${v.surveyId} AND state = 'draft'`.execute(trx);
  }
}
